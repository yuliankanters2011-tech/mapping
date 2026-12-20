/* ============================================================
   launcher.c – Mapping.exe (Windows), zelfstandige versie
   De exe bevat de héle app als payload (zie tools/pack_app.py).
   Bij het starten:
     1. payload uitlezen uit de eigen exe
     2. uitpakken naar %LOCALAPPDATA%\Mapping\app  (alleen als
        de versie veranderd is)
     3. openen in een eigen app-venster (Edge/Chrome app-modus),
        anders de standaardbrowser
   Zonder payload (los gecompileerde launcher) zoekt de exe
   index.html naast zichzelf – zoals de eerdere versie.

   Build:  sh tools/build_win_exe.sh
   ============================================================ */

#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <string.h>

#define MAGIC     "MAPAPP01"
#define MAGIC_LEN 8
#define IDX_MAX   (8u * 1024u * 1024u)   /* index max 8 MB */

/* ---------------- kleine hulpjes ---------------- */

static int fileExists(const wchar_t *p) {
    DWORD a = GetFileAttributesW(p);
    return a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY);
}

static void append(wchar_t *dst, size_t cap, const wchar_t *src) {
    size_t len = 0;
    while (dst[len]) len++;
    size_t i = 0;
    while (src[i] && len + 1 < cap) dst[len++] = src[i++];
    dst[len] = 0;
}

static void appendChar(wchar_t *dst, size_t cap, wchar_t c) {
    size_t len = 0;
    while (dst[len]) len++;
    if (len + 1 < cap) { dst[len] = c; dst[len + 1] = 0; }
}

/* little-endian lezers (veilig tegen uitlijning) */
static unsigned rd32(const unsigned char *p) {
    return (unsigned)p[0] | ((unsigned)p[1] << 8) |
           ((unsigned)p[2] << 16) | ((unsigned)p[3] << 24);
}
static unsigned short rd16(const unsigned char *p) {
    return (unsigned short)((unsigned)p[0] | ((unsigned)p[1] << 8));
}
static unsigned long long rd64(const unsigned char *p) {
    unsigned long long v = 0;
    for (int i = 7; i >= 0; i--) v = (v << 8) | p[i];
    return v;
}

/* pad → file:///URL: UTF-8 conversie + percent-encoding van alles
   behalve ongewijzigde tekens (ASCII, '/', ':') */
static void toFileUrl(const wchar_t *path, wchar_t *out, size_t cap) {
    char utf8[2 * MAX_PATH];
    int n = WideCharToMultiByte(CP_UTF8, 0, path, -1, utf8, sizeof utf8, NULL, NULL);
    out[0] = 0;
    append(out, cap, L"file:///");
    if (n <= 0) return;
    static const char hex[] = "0123456789ABCDEF";
    for (int i = 0; utf8[i]; i++) {
        unsigned char c = (unsigned char)utf8[i];
        int keep = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
                   (c >= '0' && c <= '9') ||
                   c == '/' || c == ':' || c == '-' || c == '_' ||
                   c == '.' || c == '~';
        if (keep) {
            appendChar(out, cap, (wchar_t)c);
        } else {
            wchar_t esc[4] = { L'%', (wchar_t)hex[c >> 4],
                               (wchar_t)hex[c & 15], 0 };
            append(out, cap, esc);
        }
    }
}

/* pad samenstellen uit omgevingsvariabele + achtervoegsel
   (zonder te controleren of het al bestaat) */
static int getEnvPath(wchar_t *out, size_t cap, const wchar_t *env, const wchar_t *suffix) {
    wchar_t base[MAX_PATH];
    DWORD n = GetEnvironmentVariableW(env, base, MAX_PATH);
    if (n == 0 || n >= MAX_PATH) return 0;
    out[0] = 0;
    append(out, cap, base);
    if (out[0] && out[lstrlenW(out) - 1] != L'\\') append(out, cap, L"\\");
    append(out, cap, suffix);
    return out[0] != 0;
}

/* idem, maar alleen retourneren als het bestand bestaat (browsers) */
static int buildFromEnv(wchar_t *out, size_t cap, const wchar_t *env, const wchar_t *suffix) {
    if (!getEnvPath(out, cap, env, suffix)) return 0;
    return fileExists(out);
}

/* browser in app-modus starten; geeft 1 bij succes */
static int launchAppWindow(const wchar_t *browser, const wchar_t *url) {
    wchar_t cmd[4096];
    cmd[0] = 0;
    append(cmd, 4096, L"\"");
    append(cmd, 4096, browser);
    append(cmd, 4096, L"\" --app=\"");
    append(cmd, 4096, url);
    append(cmd, 4096, L"\"");

    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    ZeroMemory(&si, sizeof(si));
    ZeroMemory(&pi, sizeof(pi));
    si.cb = sizeof(si);

    if (CreateProcessW(browser, cmd, NULL, NULL, FALSE, 0, NULL, NULL, &si, &pi)) {
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
        return 1;
    }
    return 0;
}

static void showError(const wchar_t *text) {
    MessageBoxW(NULL, text, L"Mapping – Portable kaartsoftware",
                MB_OK | MB_ICONERROR);
}

/* ================= payload (zelf uitpakken) ================= */

typedef struct {
    unsigned char *buf;   /* hele index in geheugen */
    size_t len;
    size_t pos;           /* leespositie tijdens itereren */
    char version[64];
    unsigned count;
} Idx;

static int idxU16(Idx *ix, unsigned short *v) {
    if (ix->pos + 2 > ix->len) return 0;
    *v = rd16(ix->buf + ix->pos);
    ix->pos += 2;
    return 1;
}
static int idxU32(Idx *ix, unsigned *v) {
    if (ix->pos + 4 > ix->len) return 0;
    *v = rd32(ix->buf + ix->pos);
    ix->pos += 4;
    return 1;
}
static int idxBytes(Idx *ix, void *out, unsigned n) {
    if (ix->pos + n > ix->len) return 0;
    memcpy(out, ix->buf + ix->pos, n);
    ix->pos += n;
    return 1;
}

/* index parsen (eerste doorgang: versie + telling + structuur) */
static int parseIndex(Idx *ix) {
    ix->pos = 0;
    unsigned short verLen = 0;
    if (!idxU16(ix, &verLen) || verLen == 0 || verLen >= sizeof ix->version) return 0;
    if (!idxBytes(ix, ix->version, verLen)) return 0;
    ix->version[verLen] = 0;

    unsigned peSize = 0, count = 0;
    if (!idxU32(ix, &peSize)) return 0;
    if (!idxU32(ix, &count)) return 0;
    if (count == 0 || count > 10000) return 0;
    ix->count = count;

    /* volledig valideren (padlengtes, posities, geen overloop) */
    for (unsigned i = 0; i < count; i++) {
        unsigned short plen = 0;
        unsigned long long off = 0, size = 0;
        if (!idxU16(ix, &plen) || plen == 0 || plen > 512) return 0;
        if (ix->pos + plen + 16 > ix->len) return 0;
        ix->pos += plen;
        off = rd64(ix->buf + ix->pos);
        size = rd64(ix->buf + ix->pos + 8);
        ix->pos += 16;
        if (off > 0xFFFFFFFFULL || size > 0x10000000ULL) return 0;
    }
    if (ix->pos != ix->len) return 0;
    return 1;
}

/* footer van de eigen exe lezen: [index][uint32 len][magic] */
static int readFooter(const wchar_t *selfPath, Idx *ix) {
    HANDLE h = CreateFileW(selfPath, GENERIC_READ, FILE_SHARE_READ,
                           NULL, OPEN_EXISTING, 0, NULL);
    if (h == INVALID_HANDLE_VALUE) return 0;

    LARGE_INTEGER sz;
    int ok = 0;
    ZeroMemory(ix, sizeof *ix);
    if (GetFileSizeEx(h, &sz) && sz.QuadPart > 64) {
        unsigned char tail[MAGIC_LEN];
        DWORD got = 0;
        LARGE_INTEGER off;
        off.QuadPart = sz.QuadPart - MAGIC_LEN;
        if (SetFilePointerEx(h, off, NULL, FILE_BEGIN) &&
            ReadFile(h, tail, MAGIC_LEN, &got, NULL) &&
            got == MAGIC_LEN && memcmp(tail, MAGIC, MAGIC_LEN) == 0) {
            unsigned char b4[4];
            off.QuadPart = sz.QuadPart - MAGIC_LEN - 4;
            if (SetFilePointerEx(h, off, NULL, FILE_BEGIN) &&
                ReadFile(h, b4, 4, &got, NULL) && got == 4) {
                unsigned idxLen = rd32(b4);
                if (idxLen > 0 && idxLen <= IDX_MAX &&
                    sz.QuadPart >= (LONGLONG)idxLen + 12) {
                    ix->buf = (unsigned char *)HeapAlloc(
                        GetProcessHeap(), HEAP_ZERO_MEMORY, idxLen);
                    if (ix->buf) {
                        ix->len = idxLen;
                        off.QuadPart = sz.QuadPart - MAGIC_LEN - 4 - (LONGLONG)idxLen;
                        if (SetFilePointerEx(h, off, NULL, FILE_BEGIN) &&
                            ReadFile(h, ix->buf, idxLen, &got, NULL) &&
                            got == idxLen && parseIndex(ix)) {
                            ok = 1;
                        }
                    }
                }
            }
        }
    }
    CloseHandle(h);
    if (!ok && ix->buf) {
        HeapFree(GetProcessHeap(), 0, ix->buf);
        ix->buf = NULL;
        ix->len = 0;
    }
    return ok;
}

/* alle mappen aanmaken die voor `filePath` nodig zijn */
static void ensureParentDirs(const wchar_t *filePath) {
    wchar_t tmp[MAX_PATH];
    lstrcpynW(tmp, filePath, MAX_PATH);
    for (wchar_t *p = tmp + lstrlenW(tmp); p > tmp; p--) {
        if (*p == L'\\' || *p == L'/') {
            wchar_t c = *p;
            *p = 0;
            CreateDirectoryW(tmp, NULL);   /* bestaat al → geen fout */
            *p = c;
        }
    }
}

/* één bestand uit de exe kopiëren naar `dest` */
static int extractOne(HANDLE src, unsigned long long off,
                      unsigned long long size, const wchar_t *dest) {
    LARGE_INTEGER li;
    li.QuadPart = (LONGLONG)off;
    if (!SetFilePointerEx(src, li, NULL, FILE_BEGIN)) return 0;

    ensureParentDirs(dest);
    HANDLE out = CreateFileW(dest, GENERIC_WRITE, 0, NULL,
                             CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (out == INVALID_HANDLE_VALUE) return 0;

    unsigned char buf[65536];
    unsigned long long left = size;
    int ok = 1;
    while (left > 0) {
        DWORD want = (left > sizeof buf) ? (DWORD)sizeof buf : (DWORD)left;
        DWORD got = 0, written = 0;
        if (!ReadFile(src, buf, want, &got, NULL) || got == 0) { ok = 0; break; }
        if (!WriteFile(out, buf, got, &written, NULL) || written != got) { ok = 0; break; }
        left -= got;
    }
    CloseHandle(out);
    return ok;
}

/* versie-bestand: gelijk aan ingesloten versie? */
static int versionMatches(const wchar_t *versionPath, const char *version) {
    HANDLE h = CreateFileW(versionPath, GENERIC_READ, FILE_SHARE_READ,
                           NULL, OPEN_EXISTING, 0, NULL);
    if (h == INVALID_HANDLE_VALUE) return 0;
    char buf[64];
    DWORD got = 0;
    int ok = 0;
    if (ReadFile(h, buf, sizeof buf - 1, &got, NULL)) {
        buf[got] = 0;
        ok = (strcmp(buf, version) == 0);
    }
    CloseHandle(h);
    return ok;
}

static void writeVersionFile(const wchar_t *versionPath, const char *version) {
    HANDLE h = CreateFileW(versionPath, GENERIC_WRITE, 0, NULL,
                           CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (h == INVALID_HANDLE_VALUE) return;
    DWORD len = (DWORD)strlen(version), written = 0;
    WriteFile(h, version, len, &written, NULL);
    CloseHandle(h);
}

/* payload uitpakken (overschrijft bij nieuwe versie) */
static int extractApp(const wchar_t *selfPath, const wchar_t *root, Idx *ix) {
    wchar_t versionPath[MAX_PATH];
    versionPath[0] = 0;
    append(versionPath, MAX_PATH, root);
    append(versionPath, MAX_PATH, L"\\VERSION");

    if (versionMatches(versionPath, ix->version)) return 1;  /* al actueel */

    HANDLE src = CreateFileW(selfPath, GENERIC_READ, FILE_SHARE_READ,
                             NULL, OPEN_EXISTING, 0, NULL);
    if (src == INVALID_HANDLE_VALUE) return 0;

    wchar_t dest[MAX_PATH];
    int ok = 1;
    ix->pos = 0;
    unsigned short verLen = 0;
    unsigned peSize = 0, count = 0;
    /* header overslaan (al gevalideerd in parseIndex) */
    idxU16(ix, &verLen);
    ix->pos += verLen;
    idxU32(ix, &peSize);
    idxU32(ix, &count);

    for (unsigned i = 0; i < count && ok; i++) {
        unsigned short plen = 0;
        if (!idxU16(ix, &plen)) { ok = 0; break; }
        char rel[513];
        if (!idxBytes(ix, rel, plen)) { ok = 0; break; }
        rel[plen] = 0;
        unsigned long long off = rd64(ix->buf + ix->pos);
        unsigned long long size = rd64(ix->buf + ix->pos + 8);
        ix->pos += 16;

        wchar_t relW[513];
        int wn = MultiByteToWideChar(CP_UTF8, 0, rel, -1, relW, 513);
        if (wn <= 0) { ok = 0; break; }

        dest[0] = 0;
        append(dest, MAX_PATH, root);
        append(dest, MAX_PATH, L"\\app\\");
        /* pad scheidingstekens naar Windows */
        for (wchar_t *p = relW; *p; p++) if (*p == L'/') *p = L'\\';
        append(dest, MAX_PATH, relW);

        if (!extractOne(src, off, size, dest)) ok = 0;
    }
    CloseHandle(src);

    if (ok) writeVersionFile(versionPath, ix->version);
    return ok;
}

/* ================= fallback: index.html naast de exe ================= */

static int findIndexHtml(wchar_t *out, size_t cap) {
    wchar_t exe[MAX_PATH];
    DWORD n = GetModuleFileNameW(NULL, exe, MAX_PATH);
    if (n == 0 || n >= MAX_PATH) return 0;

    wchar_t dir[MAX_PATH];
    lstrcpyW(dir, exe);
    for (int i = lstrlenW(dir) - 1; i >= 0; i--) {
        if (dir[i] == L'\\' || dir[i] == L'/') { dir[i] = 0; break; }
    }

    out[0] = 0;
    append(out, cap, dir);
    append(out, cap, L"\\index.html");
    if (fileExists(out)) return 1;

    out[0] = 0;
    append(out, cap, dir);
    append(out, cap, L"\\Mapping\\index.html");
    if (fileExists(out)) return 1;

    out[0] = 0;
    append(out, cap, dir);
    append(out, cap, L"\\mapping\\index.html");
    return fileExists(out);
}

/* ================= start ================= */

int WINAPI WinMain(HINSTANCE hInst, HINSTANCE hPrev, LPSTR pCmd, int nCmdShow) {
    (void)hInst; (void)hPrev; (void)pCmd; (void)nCmdShow;

    wchar_t self[MAX_PATH];
    if (!GetModuleFileNameW(NULL, self, MAX_PATH)) {
        showError(L"Kan het eigen pad niet bepalen.");
        return 1;
    }

    wchar_t index[MAX_PATH];
    Idx ix;
    ZeroMemory(&ix, sizeof ix);

    if (readFooter(self, &ix)) {
        /* zelfstandige exe: de hele app zit erin */
        wchar_t root[MAX_PATH];
        if (!getEnvPath(root, MAX_PATH, L"LOCALAPPDATA", L"Mapping")) {
            wchar_t tmp[MAX_PATH];
            DWORD tn = GetTempPathW(MAX_PATH, tmp);
            if (tn == 0 || tn >= MAX_PATH) {
                showError(L"Kan geen map voor Mapping vinden (LOCALAPPDATA ontbreekt).");
                if (ix.buf) HeapFree(GetProcessHeap(), 0, ix.buf);
                return 1;
            }
            lstrcpyW(root, tmp);
            if (root[0] && root[lstrlenW(root) - 1] == L'\\')
                root[lstrlenW(root) - 1] = 0;
            append(root, MAX_PATH, L"\\Mapping");
        }

        if (!extractApp(self, root, &ix)) {
            showError(
                L"Mapping kon niet worden voorbereid (uitpakken mislukt).\n"
                L"Probeer het opnieuw en sluit eventuele andere Mapping-vensters.");
            if (ix.buf) HeapFree(GetProcessHeap(), 0, ix.buf);
            return 1;
        }
        if (ix.buf) { HeapFree(GetProcessHeap(), 0, ix.buf); ix.buf = NULL; }

        index[0] = 0;
        append(index, MAX_PATH, root);
        append(index, MAX_PATH, L"\\app\\index.html");
        if (!fileExists(index)) {
            showError(
                L"index.html ontbreekt na het uitpakken.\n"
                L"Verwijder de map %LOCALAPPDATA%\\Mapping en probeer opnieuw.");
            return 1;
        }
    } else {
        /* losse launcher zonder payload: app naast de exe zoeken */
        if (!findIndexHtml(index, MAX_PATH)) {
            showError(
                L"Kan de Mapping-app niet vinden.\n\n"
                L"Deze exe bevat geen ingesloten app en er is geen index.html "
                "naast de exe.\nGebruik de meegeleverde release/Mapping.exe "
                "of houd index.html naast dit bestand.");
            return 1;
        }
    }

    wchar_t url[2 * MAX_PATH];
    toFileUrl(index, url, 2 * MAX_PATH);

    /* 1) Edge in app-modus (op elke Windows 10/11) */
    wchar_t app[MAX_PATH];
    if (buildFromEnv(app, MAX_PATH, L"ProgramFiles(x86)",
                     L"Microsoft\\Edge\\Application\\msedge.exe") &&
        launchAppWindow(app, url)) return 0;
    if (buildFromEnv(app, MAX_PATH, L"ProgramFiles",
                     L"Microsoft\\Edge\\Application\\msedge.exe") &&
        launchAppWindow(app, url)) return 0;
    if (buildFromEnv(app, MAX_PATH, L"LocalAppData",
                     L"Microsoft\\Edge\\Application\\msedge.exe") &&
        launchAppWindow(app, url)) return 0;

    /* 2) Chrome in app-modus */
    if (buildFromEnv(app, MAX_PATH, L"ProgramFiles(x86)",
                     L"Google\\Chrome\\Application\\chrome.exe") &&
        launchAppWindow(app, url)) return 0;
    if (buildFromEnv(app, MAX_PATH, L"ProgramFiles",
                     L"Google\\Chrome\\Application\\chrome.exe") &&
        launchAppWindow(app, url)) return 0;
    if (buildFromEnv(app, MAX_PATH, L"LocalAppData",
                     L"Google\\Chrome\\Application\\chrome.exe") &&
        launchAppWindow(app, url)) return 0;

    /* 3) standaardbrowser */
    if ((INT_PTR)ShellExecuteW(NULL, L"open", index, NULL, NULL, SW_SHOWNORMAL) <= 32) {
        showError(L"Mapping kon niet worden geopend.\n"
                  L"Open het bestand index.html handmatig in je browser.");
        return 1;
    }
    return 0;
}
