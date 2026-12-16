// Blocks a live launch while business details are missing. It can't replace the launch checks.
import { readFileSync } from "node:fs";
import { store } from "../store.config.ts";

const problems: string[] = [];
const look = (value: unknown, where: string): void => {
	if (typeof value === "string" && /TO CONFIRM|sample|^your (store|shop|opening)/i.test(value))
		problems.push(`${where} still has placeholder text`);
	else if (value && typeof value === "object")
		for (const [key, inner] of Object.entries(value)) look(inner, `${where}.${key}`);
};
look(store, "store");

if (readFileSync("store.config.ts", "utf8").includes("TEST ONLY"))
	problems.push("store.config.ts still has something marked TEST ONLY");

const online = readFileSync("cloudflare.config.ts", "utf8");
const setting = (name: string) =>
	new RegExp(`const ${name}(?:: string)? = "(.*)";`).exec(online)?.[1] ?? "";
const id = setting("STORE_ID");
if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(id) || id === "sample-store")
	problems.push("STORE_ID needs this store's own name, in small letters, numbers and dashes");
if (!setting("DOMAIN")) problems.push("DOMAIN is empty");
if (!/^234[789][01]\d{8}$/.test(store.whatsapp) || store.whatsapp === "2348000000000")
	problems.push("store.whatsapp needs the real number, starting with 234");
if (store.photos.hero && !store.photos.heroAlt)
	problems.push("store.photos.heroAlt needs a few words on what the photo shows");
if (store.checkout === "paystack") {
	if (!store.accessTeam || store.accessAud.length === 0)
		problems.push("the owner's login isn't set up (accessTeam and accessAud)");
	if (!setting("EMAIL_FROM") || !store.ownerEmail)
		problems.push("order alerts aren't set up (EMAIL_FROM and ownerEmail)");
}

if (problems.length) {
	console.error(`Not ready to go live:\n- ${problems.join("\n- ")}`);
	process.exit(1);
}
console.log(
	"Business details are complete. Run every check in launch-checks.md before taking real money.",
);
