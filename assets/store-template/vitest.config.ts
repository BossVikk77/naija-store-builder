import { readFileSync } from "node:fs";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

declare module "vitest" {
	interface ProvidedContext {
		migrations: Awaited<ReturnType<typeof readD1Migrations>>;
		sample: string[];
	}
}

export default defineConfig(async () => ({
	plugins: [cloudflareTest({ config: true })],
	test: {
		provide: {
			migrations: await readD1Migrations("./migrations"),
			sample: readFileSync("./sample-data.sql", "utf8")
				.replace(/^--.*$/gm, "")
				.split(";")
				.map((sql) => sql.trim())
				.filter(Boolean),
		},
	},
}));
