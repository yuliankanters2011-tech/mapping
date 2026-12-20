/* Zie urlbuild.c – pad → file-URL. Puur C, overal testbaar. */
#ifndef MAPPING_URLBUILD_H
#define MAPPING_URLBUILD_H

#include <stddef.h>

/* Zet `path` (Windows-pad, '\\' of '/') om in "file:///..." in `out`.
   Geeft de lengte terug (zonder nul), of 0 bij overloop/fout. */
size_t buildFileUrl(const wchar_t *path, wchar_t *out, size_t cap);

#endif
