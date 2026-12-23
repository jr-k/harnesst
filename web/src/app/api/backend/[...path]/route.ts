import { NextRequest } from "next/server";

const getBackendUrl = () => process.env.BACKEND_URL || "http://localhost:8000";

const getPublicHost = (request: NextRequest) => {
	const frontendUrl = process.env.FRONTEND_URL;
	return frontendUrl ? new URL(frontendUrl).host : request.nextUrl.host;
};

const EXACT_BACKEND_PATHS = new Set([
	"docs",
	"openapi.json",
	"mcp",
	"register",
	"authorize",
	"token",
	"revoke",
]);

async function proxyRequest(
	request: NextRequest,
	context: { params: Promise<{ path: string[] }> },
) {
	const { path } = await context.params;
	let pathSegment = Array.isArray(path) ? path.join("/") : path;
	// FastAPI returns 307 for POST /mcp-servers → /mcp-servers/; avoid redirect by
	// adding trailing slash for single-segment (collection) paths.
	if (
		path.length === 1 &&
		!pathSegment.endsWith("/") &&
		!EXACT_BACKEND_PATHS.has(pathSegment)
	) {
		pathSegment += "/";
	}
	const url = `${getBackendUrl()}/${pathSegment}${request.nextUrl.search}`;
	const headers = new Headers(request.headers);
	// Only proxy.ts may say a request comes from a preview's own origin.
	headers.delete("x-harnesst-preview-host");
	if (pathSegment === "mcp") {
		// FastMCP validates Host to prevent DNS rebinding. Preserve the public
		// MCP host instead of letting fetch replace it with the Docker service
		// name (backend:8000), which the transport correctly rejects.
		headers.set("host", getPublicHost(request));
	} else {
		headers.delete("host");
	}

	let response: Response;
	try {
		response = await fetch(url, {
			method: request.method,
			headers,
			body: request.body,
			redirect: "manual",
			// Without this, a closed tab leaves the upstream SSE stream open until
			// Cloud Run's request timeout, pinning a backend concurrency slot.
			signal: request.signal,
			// @ts-expect-error - duplex is required for streaming bodies
			duplex: "half",
		});
	} catch (error) {
		// The client left before the backend answered; nobody reads this. Next
		// aborts the signal with its own `ResponseAborted` reason, not an
		// `AbortError`, so the error's name cannot identify this case.
		if (request.signal.aborted) {
			return new Response(null, { status: 499 });
		}
		throw error;
	}

	// fetch already decoded any Content-Encoding on the backend response, so
	// the encoding headers describe a body we no longer have — forwarding
	// them makes the browser try to gunzip plain JSON and fail every call.
	const responseHeaders = new Headers(response.headers);
	responseHeaders.delete("content-encoding");
	responseHeaders.delete("content-length");

	if (pathSegment === "openapi.json" && response.ok) {
		const schema = (await response.json()) as {
			servers?: Array<{ url: string }>;
		};
		// Swagger is exposed through the frontend, while the API itself remains
		// behind the same-origin backend proxy. Advertise that public prefix so
		// "Try it out" never targets a frontend page such as /threads directly.
		schema.servers = [{ url: "/api/backend" }];
		responseHeaders.set("content-type", "application/json");
		return Response.json(schema, {
			status: response.status,
			headers: responseHeaders,
		});
	}

	return new Response(response.body, {
		status: response.status,
		headers: responseHeaders,
	});
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;
