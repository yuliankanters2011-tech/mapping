/* ============================================================
   url_test.c – test voor tools/win32/urlbuild.c
   Compileer met -fshort-wchar (16-bits wchar_t, zoals Windows):

     zig cc -fshort-wchar -o url_test_bin tests/url_test.c tools/win32/urlbuild.c
     ./url_test_bin
   ============================================================ */

#include <stdio.h>
#include <string.h>
#include "../tools/win32/urlbuild.h"

static int failed = 0;
static int total = 0;

static void check(const wchar_t *in, const char *expect) {
    wchar_t out[2048];
    char got[2048];
    total++;
    size_t n = buildFileUrl(in, out, 2048);
    if (n == 0) {
        printf("  [FAIL] buildFileUrl gaf 0 terug (overloop?)\n");
        failed++;
        return;
    }
    size_t i = 0;
    for (; i < n && out[i]; i++) got[i] = (char)out[i];
    got[i] = 0;
    if (strcmp(got, expect) != 0) {
        printf("  [FAIL]\n    got: %s\n    exp: %s\n", got, expect);
        failed++;
    } else {
        printf("  [ok]   %s\n", got);
    }
}

int main(void) {
    printf("urlbuild-tests:\n");

    /* de bug van v1.1.0: backslashes mogen niet %5C worden, C: moet blijven */
    check(L"C:\\Users\\Yulian\\AppData\\Local\\Mapping\\app\\index.html",
          "file:///C:/Users/Yulian/AppData/Local/Mapping/app/index.html");

    /* spaties in paden (USB-sticks met tussenruimtes) */
    check(L"E:\\My Stick\\Mapping\\index.html",
          "file:///E:/My%20Stick/Mapping/index.html");

    /* al bestaande vormen blijven goed */
    check(L"D:\\maps\\index.html", "file:///D:/maps/index.html");
    check(L"C:/al/gemengd/slashes/index.html",
          "file:///C:/al/gemengd/slashes/index.html");

    /* vreemde tekens die geëncodet móeten worden */
    check(L"C:\\Data #1\\a?b%c.html",
          "file:///C:/Data%20%231/a%3Fb%25c.html");
    check(L"C:\\met\\\"quote.html",
          "file:///C:/met/%22quote.html");

    /* unicode in mapnamen → UTF-8 percent-encoded */
    check(L"D:\\maps\\caf\xE9\\index.html",
          "file:///D:/maps/caf%C3%A9/index.html");

    /* pad met alleen een bestand in de huidige map-achtige vorm */
    check(L"index.html", "file:///index.html");

    printf("%d/%d geslaagd\n", total - failed, total);
    return failed ? 1 : 0;
}
