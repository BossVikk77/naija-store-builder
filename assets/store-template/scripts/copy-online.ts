// Copies the products, photos and delivery areas on this computer to an online store that has none yet.
// It never changes or deletes anything already online: if products are there, it stops. If the network fails
// part way, run it again and it carries on.
// Use: npm run db:online -- <database ID>
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [target, ...extra] = process.argv.slice(2);
if (!target) throw new Error("Add the online store's database ID.");

function cf(...args: string[]): string {
	const { status, stdout, stderr } = spawnSync(
		process.execPath,
		["node_modules/cf/bin/cf", ...args],
		{
			encoding: "utf8",
			maxBuffer: 100_000_000,
		},
	);
	if (status) throw new Error(stderr + stdout);
	return stdout;
}
const here = "00000000-0000-4000-8000-000000000001";
const read = (sql: string): string[][] =>
	JSON.parse(cf("d1", "raw", here, "--local", "--quiet", "--sql", sql))[0].results.rows;

if (read("SELECT id FROM products WHERE name LIKE 'Sample %'").length)
	throw new Error("Practice products are still here. Delete them, then try again.");

// quote() is the database's own way to write a value safely.
const copy = (table: string, columns: string) =>
	read(`SELECT ${columns.replace(/\w+/g, "quote($&)")} FROM ${table} ORDER BY id`).map(
		(row) => `INSERT INTO ${table} (${columns}) VALUES (${row.join(", ")});`,
	);
const files = [
	[
		...copy("products", "id, name, category, description, specs, delivery, active"),
		...copy("variants", "id, product_id, label, price_kobo, stock, active"),
		...copy("zones", "id, state, name, fee_kobo, bulky_fee_kobo, time, pickup, active"),
	],
];
// One command can hold 100 KB, so each photo goes in pieces.
for (const [id] of read("SELECT id FROM photos ORDER BY added_at, id")) {
	const [[product, type, added, option, data] = []] = read(
		`SELECT product_id, type, added_at, quote(variant_id), hex(data) FROM photos WHERE id = '${id}'`,
	);
	const [first, ...rest] = data!.match(/.{1,90000}/g)!;
	files.push([
		`INSERT INTO photos (id, product_id, type, data, added_at, variant_id) VALUES ('${id}', ${product}, '${type}', x'${first}', ${added}, ${option});`,
		...rest.map(
			(piece) => `UPDATE photos SET data = CAST(data || x'${piece}' AS BLOB) WHERE id = '${id}';`,
		),
	]);
}

const folder = mkdtempSync(join(tmpdir(), "store-copy-"));
let added: unknown[];
try {
	for (const [i, lines] of files.entries())
		writeFileSync(join(folder, `${String(i).padStart(4, "0")}.sql`), lines.join("\n"));
	added = JSON.parse(
		cf("d1", "migrations", "apply", target, "--dir", folder, "--table", "store_copy", ...extra),
	);
} finally {
	rmSync(folder, { recursive: true });
}
console.log(
	added.length
		? `Done. The online store has every product, delivery area and photo (${files.length - 1}).`
		: "This was copied before, so nothing changed. Make changes in the store's owner pages.",
);
