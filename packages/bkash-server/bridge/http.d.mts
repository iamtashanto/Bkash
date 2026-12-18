import type { IncomingMessage, ServerResponse } from "node:http";

export function readObject(request: IncomingMessage): Promise<Record<string, unknown>>;
export function send(response: ServerResponse, status: number, body: object): void;
