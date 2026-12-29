// A stand-in for a LiteLLM gateway with two models, in the test's process.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/** Starts one that takes the key `test-key`; answers its address. It ends with the test's process. */
export async function standInGateway(): Promise<string> {
	const server = createServer((request, response) => {
		const known = request.url === "/v1/models" && request.headers.authorization === "Bearer test-key";
		response.writeHead(known ? 200 : 404, { "content-type": "application/json" });
		response.end(JSON.stringify(known ? { data: [{ id: "claude-sonnet-4-5" }, { id: "gpt-4o" }] } : { error: "no" }));
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	server.unref();
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
