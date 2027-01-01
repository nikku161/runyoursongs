/** One-off: connect your Spotify account and verify who you are. */
import { login } from "../spotify/auth.ts";
import { whoAmI } from "../spotify/library.ts";

await login();
console.log(`Connected as: ${await whoAmI()}`);
