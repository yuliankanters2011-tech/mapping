/* ============================================================
   launcher.c – Mapping.exe (Windows)
   Zoekt index.html naast zichzelf en opent Mapping in een
   eigen app-venster (Edge/Chrome "app-modus"), of andersom in
   de standaardbrowser. Volledig zelfstandig: geen runtime nodig.

   Build:  python -m ziglang build-exe tools/win32/launcher.c \
             electron/app.rc -target x86_64-windows-gnu \
             -O ReleaseSmall --subsystem windows -lshell32 -luser32 \
             -o release/Mapping.exe
   ============================================================ */

#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>

/* ---------------- kleine hulpjes ---------------- */

static int fileExists(const wchar_t *p) {
    DWORD a = GetFileAttributesW(p);
    return a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY);
}

/* begrensde wide-string toevoegen (geen printf nodig) */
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

/* percent-encode de tekens die in een file-URL niet mogen voorkomen */
static void appendUrlSafe(wchar_t *dst, size_t cap, wchar_t c) {
    switch (c) {
        case L' ':  append(dst, cap, L"%20"); break;
        case L'"':  append(dst, cap, L"%22"); break;
        case L'#':  append(dst, cap, L"%23"); break;
        case L'?':  append(dst, cap, L"%3F"); break;
        case L'%':  append(dst, cap, L"%25"); break;
        default:    appendChar(dst, cap, c); break;
    }
}

/* pad → file:///URL */
static void toFileUrl(const wchar_t *path, wchar_t *out, size_t cap) {
    out[0] = 0;
    append(out, cap, L"file:///");
    for (const wchar_t *p = path; *p; p++) {
        wchar_t c = (*p == L'\\') ? L'/' : *p;
        appendUrlSafe(out, cap, c);
    }
}

/* pad samenstellen uit omgevingsvariabele + achtervoegsel */
static int buildFromEnv(wchar_t *out, size_t cap, const wchar_t *env, const wchar_t *suffix) {
    wchar_t base[MAX_PATH];
    DWORD n = GetEnvironmentVariableW(env, base, MAX_PATH);
    if (n == 0 || n >= MAX_PATH) return 0;
    out[0] = 0;
    append(out, cap, base);
    if (out[0] && out[lstrlenW(out) - 1] != L'\\') append(out, cap, L"\\");
    append(out, cap, suffix);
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

static int findIndexHtml(wchar_t *out, size_t cap) {
    wchar_t exe[MAX_PATH];
    DWORD n = GetModuleFileNameW(NULL, exe, MAX_PATH);
    if (n == 0 || n >= MAX_PATH) return 0;

    /* map van de exe bepalen */
    wchar_t dir[MAX_PATH];
    lstrcpyW(dir, exe);
    for (int i = lstrlenW(dir) - 1; i >= 0; i--) {
        if (dir[i] == L'\\' || dir[i] == L'/') { dir[i] = 0; break; }
    }

    /* kandidaat 1: index.html naast de exe */
    out[0] = 0;
    append(out, cap, dir);
    append(out, cap, L"\\index.html");
    if (fileExists(out)) return 1;

    /* kandidaat 2: exe staat één map hoger, app in Mapping\\ */
    out[0] = 0;
    append(out, cap, dir);
    append(out, cap, L"\\Mapping\\index.html");
    if (fileExists(out)) return 1;

    /* kandidaat 3: dezelfde map, kleine letters (mapnaam maakt niet uit) */
    out[0] = 0;
    append(out, cap, dir);
    append(out, cap, L"\\mapping\\index.html");
    return fileExists(out);
}

/* ---------------- start ---------------- */

int WINAPI WinMain(HINSTANCE hInst, HINSTANCE hPrev, LPSTR pCmd, int nCmdShow) {
    (void)hInst; (void)hPrev; (void)pCmd; (void)nCmdShow;

    wchar_t index[MAX_PATH];
    if (!findIndexHtml(index, MAX_PATH)) {
        MessageBoxW(NULL,
            L"Kan index.html niet vinden.\n\n"
            L"Houd Mapping.exe naast de inhoud van de Mapping-map:\n"
            L"  Mapping.exe\n"
            L"  index.html\n"
            L"  css\\, js\\, vendor\\, offline\\ ...\n\n"
            L"De map moet compleet op je USB-stick blijven staan.",
            L"Mapping – Portable kaartsoftware",
            MB_OK | MB_ICONERROR);
        return 1;
    }

    wchar_t url[2 * MAX_PATH];
    toFileUrl(index, url, 2 * MAX_PATH);

    /* 1) Edge in app-modus (staat op elke Windows 10/11) */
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

    /* 3) alles: standaardbrowser */
    if ((INT_PTR)ShellExecuteW(NULL, L"open", index, NULL, NULL, SW_SHOWNORMAL) <= 32) {
        MessageBoxW(NULL,
            L"Mapping kon niet worden geopend.\n"
            L"Open het bestand index.html handmatig in je browser.",
            L"Mapping – Portable kaartsoftware",
            MB_OK | MB_ICONWARNING);
        return 1;
    }
    return 0;
}
