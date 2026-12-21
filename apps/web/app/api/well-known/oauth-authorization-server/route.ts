import { serverMetadata } from "@jotacular/auth";
import { authServer } from "@/auth";

/** How an MCP client finds out where to register and where to send the person. RFC 8414. */
export const GET = (request: Request): Promise<Response> => serverMetadata(authServer(), request);
