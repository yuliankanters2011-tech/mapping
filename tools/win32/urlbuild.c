/* ============================================================
   urlbuild.c – zet een Windows-pad om in een geldige file-URL.

   Puur C (geen windows.h), zodat het op elk platform getest kan
   worden (tests/url_test.c, -fshort-wchar voor 16-bits wchar_t).

   Regels:
     - '\' → '/'  (pad-scheidingstekens)
     - behoud: A-Za-z0-9 / : - _ . ~   (o.a. C:/ en / blijven staan)
     - alles anders → %XX van de UTF-8-bytes (spaties, unicode, # ? %)
   ============================================================ */

#include "urlbuild.h"

static int unreserved(unsigned char b) {
    return (b >= 'A' && b <= 'Z') || (b >= 'a' && b <= 'z') ||
           (b >= '0' && b <= '9') ||
           b == '/' || b == ':' || b == '-' || b == '_' ||
           b == '.' || b == '~';
}

static int putChar(wchar_t *out, size_t cap, size_t *pos, wchar_t c) {
    if (*pos + 1 >= cap) return 0;          /* ruimte voor teken + nul */
    out[(*pos)++] = c;
    return 1;
}

static int putByte(wchar_t *out, size_t cap, size_t *pos, unsigned char b) {
    static const wchar_t hex[] = L"0123456789ABCDEF";
    if (unreserved(b)) return putChar(out, cap, pos, (wchar_t)b);
    if (*pos + 3 >= cap) return 0;          /* ruimte voor %XX + nul */
    out[(*pos)++] = L'%';
    out[(*pos)++] = hex[b >> 4];
    out[(*pos)++] = hex[b & 0x0F];
    return 1;
}

/* UTF-16 codepoint → UTF-8-bytes percent-encoden */
static int putCp(wchar_t *out, size_t cap, size_t *pos, unsigned cp) {
    if (cp < 0x80) {
        return putByte(out, cap, pos, (unsigned char)cp);
    }
    if (cp < 0x800) {
        return putByte(out, cap, pos, (unsigned char)(0xC0 | (cp >> 6))) &&
               putByte(out, cap, pos, (unsigned char)(0x80 | (cp & 0x3F)));
    }
    if (cp < 0x10000) {
        return putByte(out, cap, pos, (unsigned char)(0xE0 | (cp >> 12))) &&
               putByte(out, cap, pos, (unsigned char)(0x80 | ((cp >> 6) & 0x3F))) &&
               putByte(out, cap, pos, (unsigned char)(0x80 | (cp & 0x3F)));
    }
    return putByte(out, cap, pos, (unsigned char)(0xF0 | (cp >> 18))) &&
           putByte(out, cap, pos, (unsigned char)(0x80 | ((cp >> 12) & 0x3F))) &&
           putByte(out, cap, pos, (unsigned char)(0x80 | ((cp >> 6) & 0x3F))) &&
           putByte(out, cap, pos, (unsigned char)(0x80 | (cp & 0x3F)));
}

size_t buildFileUrl(const wchar_t *path, wchar_t *out, size_t cap) {
    if (!path || !out || cap < 10) return 0;

    size_t pos = 0;
    const wchar_t prefix[] = L"file:///";
    for (size_t i = 0; prefix[i]; i++) {
        if (!putChar(out, cap, &pos, prefix[i])) return 0;
    }

    for (size_t i = 0; path[i]; i++) {
        unsigned u = (unsigned)path[i];
        unsigned cp;

        if (u == (unsigned)L'\\') {
            cp = '/';                       /* pad-scheiding naar voren */
        } else if (u < 0xD800 || u > 0xDFFF) {
            cp = u;
        } else if (u <= 0xDBFF && path[i + 1] >= 0xDC00 && path[i + 1] <= 0xDFFF) {
            /* surrogate-paar (emoji e.d. in mapnamen) */
            cp = 0x10000u + ((u - 0xD800u) << 10) +
                 ((unsigned)path[i + 1] - 0xDC00u);
            i++;
        } else {
            cp = 0xFFFD;                    /* losse surrogate → vervangteken */
        }

        if (!putCp(out, cap, &pos, cp)) return 0;
    }

    out[pos] = 0;
    return pos;
}
