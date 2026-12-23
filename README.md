# OoT Save

Experimental reconstruction of an Ocarina of Time remake save for Longshot from a synced Zelda Notes adventure. It reads progress and builds a new slot locally in the browser. It never writes to the console.

## Run locally

Use Node.js 22 or newer. No runtime packages are required.

```sh
node server.mjs
```

Open http://127.0.0.1:4173 in Chrome. Sync your adventure with Zelda Notes, sign in with Nintendo, then copy the link behind **Select this person** and paste it into the site. Choose **Extract save file from Zelda Notes**. Review the totals and inferred rewards before downloading the ZIP.

Close Longshot, back up your saves and use a separate test profile. Copy only the extracted slot_00 directory into that profile’s saves/save/&lt;user&gt;/ directory. Never overwrite your working slot. This is an experimental reconstruction and may have inconsistent world state or blocked progression.

## How it works

The server follows the [CoralWeb](https://github.com/Dycool/nso-webapp) sign-in flow, gets a game-specific token and opens Zelda Notes. It discovers the selector actions, selects Ocarina of Time and requests the home screen and eleven menus listed in public/notes.mjs. The browser maps the returned progress to revision 2982123. No manual menu navigation is required.

The app writes mapped collectibles, songs, quests, dungeon items, locations and enemy counters. Optional inference uses chest rewards, story events, item usage and boss defeats. Inference also restores small keys from opened chests because the exact doors unlocked are unknown. The starting position and form remain child Link in Kokiri Forest. Current rupees, ammo, equipment slots, local switches and other unobserved values can differ. The ZIP includes conversion.json with mapping decisions and notes.json with private progress details, including some data with no known save field.

## Hosting and privacy

Sign-in requires the same-origin API. Static GitHub Pages alone cannot run it. The included wrangler.toml also supports hosting the site and API together on Cloudflare Workers. Run `node --test` for offline tests. Live Nintendo sign-in and loading a reconstructed slot in-game require separate verification.

Only sign in on a trusted instance. Nintendo handles your password. This server receives the copied authorization code and verifier. With consent, it uses [nxapi](https://github.com/samuelthomas2774/nxapi) for attestation and Coral request processing, which shares Nintendo ID and Coral access tokens, account identifiers, locale and birth date with that provider. The app has no credential database. The tab keeps the game token in memory until sign-out or reload. Keep redirect links, network captures and exported records private.

## Credits

The sign-in and service flow are adapted from Dycool’s CoralWeb and its worker under LICENSE-CoralWeb. The scrubbed starter slot comes from [Longshot’s kokiri-start fixture](https://git.magicbean.dev/MagicBeanDev/Longshot/src/commit/b2d854406703aac85a8104b6e799f2fe556db4e1/assets/saves). See public/base for the original description and license. Unofficial project, unaffiliated with Nintendo.
