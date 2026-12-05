// Every setting the project reads, declared once and grouped by the part it
// configures. `.env.example`, the check command, the server and the headless
// client all work from this list. A new optional part adds its section here.

import { defineSection, path, port, text, url } from './env.ts';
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

/** Every section, in the order `.env.example` lists them. */
export const sections: AnySection[] = [serverSection, clientSection, developmentSection];

/** Variables that are not settings but are no typo either. */
export const alsoKnown = [
  // The shared token of version 0.1. The server says so itself when it is still set.
  'VAULTSYNC_TOKEN',
];
