# @vaultsync/ui

The look that the admin dashboard and the web editor share: the palette, the font families and the MUI theme of the Paper designs.

```ts
import { color, font, theme } from '@vaultsync/ui/theme';
```

It is source only. The dashboard's bundler and the editor's build compile it with their own code, so there is nothing to build here. The fonts themselves are loaded by each application from `@fontsource`.
