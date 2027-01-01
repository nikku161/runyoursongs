/** One-off: connect your Strava account. */
import { login } from "../strava/auth.ts";
import { stravaGet } from "../strava/client.ts";

await login();
const me = await stravaGet<{ firstname: string; lastname: string }>("/athlete");
console.log(`Connected as: ${me.firstname} ${me.lastname}`);
