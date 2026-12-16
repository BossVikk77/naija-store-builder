// Replaces ALL products, delivery areas and orders on this computer with the ones in a file. `--local` keeps it
// away from the online store. Photos in product-photos, named by product number such as 12.jpg, are added too.
// Use: npm run db:sample, or npm run db:products (with `npm run dev` on, if there are photos).
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const file = process.argv[2]!;
const clear = ["order_items", "orders", "photos", "variants", "products", "zones"]
	.map((table) => `DELETE FROM ${table};`)
	.join("\n");
const sql = `${clear}\n${readFileSync(file, "utf8").replace(/^--.*$/gm, "")}`.trim();
const cli = "node_modules/cf/bin/cf";
const id = "00000000-0000-4000-8000-000000000001";
const { status } = spawnSync(
	process.execPath,
	[cli, "d1", "raw", id, "--local", "--quiet", "--sql", sql],
	{ stdio: "inherit" },
);
if (status !== 0) process.exit(status ?? 1);

// Photos go in through the owner's page, the same way the owner adds them.
const site = "http://localhost:5173";
const folder = "product-photos";
const photos =
	file === "products.sql" && existsSync(folder)
		? readdirSync(folder).filter((name) => /^\d+\.jpg$/.test(name))
		: [];
for (const photo of photos) {
	const form = new FormData();
	form.set("photo", new File([readFileSync(`${folder}/${photo}`)], photo, { type: "image/jpeg" }));
	const answer = await fetch(`${site}/owner/products/${photo.replace(".jpg", "")}/photo`, {
		method: "POST",
		headers: { Origin: site },
		body: form,
		redirect: "manual",
	});
	if (answer.status !== 303) throw new Error(`${photo} wasn't added: ${answer.status}`);
}
console.log(`Products added from ${file}, with ${photos.length} photos.`);
