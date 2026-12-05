// Every setting the project reads, declared once and grouped by the part it
// configures. `.env.example`, the check command, the server and the headless
// client all work from this list. A new optional part adds its section here.

import { defineSection, integer, path, port, text, url } from './env.ts';
import type { AnySection } from './env.ts';

export const serverSection = defineSection({
  name: 'server',
  title: 'Server',
  variables: {
    VAULTSYNC_ADMIN_PASSWORD: text({
      description:
        'Password of the first administrator, at least 12 characters. Used only for the first start, while the server has no users; ignored afterwards.',
      secret: true,
      fillIn: true,
    }),
    VAULTSYNC_ADMIN_USER: text({
      description: 'Name of the first administrator. Used only for the first start.',
      default: 'admin',
    }),
    VAULTSYNC_DATA: path({
      description: 'Folder for the database and the stored file contents. Created when it does not exist.',
      default: './data',
    }),
    PORT: port({
      description: 'Port the server listens on, for sync, the API and the dashboard.',
      default: 8787,
    }),
  },
});

export const clientSection = defineSection({
  name: 'client',
  title: 'Headless client (yarn client)',
  variables: {
    VAULTSYNC_URL: url({ description: 'Address of the server. Same as --url.' }),
    VAULTSYNC_USER: text({ description: 'Your user name, for login. Same as --user.' }),
    VAULTSYNC_VAULT: text({ description: 'The vault to sync. Same as --vault.' }),
    VAULTSYNC_DIR: path({ description: 'The folder to keep in sync. Same as --dir.' }),
    VAULTSYNC_DEVICE: text({ description: "A name for this machine. Same as --device. Without it, the machine's host name." }),
    VAULTSYNC_PASSWORD: text({
      description: 'Your password, for login in scripts. Without it, login asks. It is never saved.',
      secret: true,
    }),
    VAULTSYNC_DEVICE_TOKEN: text({
      description: 'A device token to use in place of the one login saved in the folder.',
      secret: true,
    }),
  },
});

export const developmentSection = defineSection({
  name: 'development',
  title: 'Plugin development (yarn dev:plugin)',
  optional: true,
  variables: {
    VAULTSYNC_DEV_VAULT: path({
      description:
        'An Obsidian vault kept for development. Each development build of the plugin is copied into its .obsidian/plugins/vaultsync folder.',
      required: true,
    }),
  },
});

/** An `https://` origin, or `http://localhost` for a trial on one machine. No path and no trailing slash. */
export const WORKSPACE_ORIGIN_RE = /^(https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?|http:\/\/localhost(:\d{1,5})?)$/;

/** Said wherever a workspace origin is refused. */
export const WORKSPACE_ORIGIN_HINT =
  'an https:// origin such as https://obsidian.example.com: the workspace origin must use HTTPS (http:// is accepted only for localhost)';

export const workspacesSection = defineSection({
  name: 'workspaces',
  title: 'Obsidian in the browser',
  optional: true,
  switch: 'VAULTSYNC_WORKSPACE_ORIGIN',
  variables: {
    VAULTSYNC_WORKSPACE_ORIGIN: text({
      description:
        'Address at which users open their hosted Obsidian, e.g. https://obsidian.example.com. Switches on the workspace sign-in page and the check the reverse proxy calls. With Docker Compose leave this unset and set WORKSPACE_HOST below: compose.yaml passes it on.',
      pattern: WORKSPACE_ORIGIN_RE,
      hint: WORKSPACE_ORIGIN_HINT,
    }),
  },
});

const HOST_RE = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;

/** Read by Docker Compose from the same `.env`, not by the server. Declared here so the file has one description. */
export const composeSection = defineSection({
  name: 'compose',
  title: 'Docker Compose (docker compose up)',
  variables: {
    COMPOSE_PROFILES: text({
      description:
        'Set to hosted to also run the reverse proxy and one Obsidian per user (see "Obsidian in the browser" in the README). Unset, only the VaultSync server runs.',
    }),
    COMPOSE_FILE: text({
      description:
        'With the hosted profile, set to compose.yaml:compose.workspaces.yaml so the workspaces written by `yarn hosted:users` are included.',
    }),
    SYNC_HOST: text({
      description: 'Hosted profile: the DNS name devices sync with, e.g. sync.example.com. The proxy obtains its certificate.',
      pattern: HOST_RE,
      hint: 'a host name such as sync.example.com',
    }),
    WORKSPACE_HOST: text({
      description: 'Hosted profile: the DNS name users open for Obsidian in the browser, e.g. obsidian.example.com.',
      pattern: HOST_RE,
      hint: 'a host name such as obsidian.example.com',
    }),
    OBSIDIAN_IMAGE: text({
      description: 'Hosted profile: the Obsidian image, pinned to a version. Change the tag to upgrade.',
      default: 'lscr.io/linuxserver/obsidian:v1.15.1-ls156',
    }),
    CADDY_IMAGE: text({
      description: 'Hosted profile: the reverse proxy image, pinned to a version.',
      default: 'caddy:2.11.9-alpine',
    }),
    WORKSPACE_MEMORY: text({
      description: 'Hosted profile: the most memory one workspace may use. A workspace that goes over is stopped and restarted.',
      default: '2g',
      pattern: /^\d+[kmg]$/,
      hint: 'an amount such as 2g or 1536m',
    }),
    PUID: integer({
      description: 'Hosted profile: the user id that owns the files inside each workspace.',
      default: 1000,
      min: 0,
      max: 65535,
    }),
    PGID: integer({
      description: 'Hosted profile: the group id that owns the files inside each workspace.',
      default: 1000,
      min: 0,
      max: 65535,
    }),
    TZ: text({ description: 'Hosted profile: the time zone inside each workspace, e.g. Europe/Berlin.', default: 'Etc/UTC' }),
  },
});

/** Every section, in the order `.env.example` lists them. */
export const sections: AnySection[] = [serverSection, clientSection, developmentSection, workspacesSection, composeSection];

/** Variables that are not settings but are no typo either. */
export const alsoKnown = [
  // The shared token of version 0.1. The server says so itself when it is still set.
  'VAULTSYNC_TOKEN',
];
