/**
 * A sandboxed run's only way out: a proxy on this machine that opens a tunnel
 * to the model providers and refuses every other host. It sees host names and
 * encrypted bytes, never what a request says.
 */

import * as http from "node:http";
import * as net from "node:net";

/** The hosts that answer for a Claude or a Codex model, and check their logins. */
export const MODEL_HOSTS: readonly string[] = ["api.anthropic.com", "api.openai.com", "chatgpt.com", "auth.openai.com"];

/** A model that OpenRouter carries needs no other host. */
export const OPENROUTER_HOSTS: readonly string[] = ["openrouter.ai"];

export interface AllowListProxy {
  port: number;
  /** `host:port` of every refused tunnel, in order, repeats included. */
  refused: string[];
  close: () => Promise<void>;
}

class ProxyAddressError extends Error {
  constructor() {
    super("The sandbox proxy has no port");
    this.name = "ProxyAddressError";
  }
}

export async function startAllowListProxy(hosts: readonly string[]): Promise<AllowListProxy> {
  const refused: string[] = [];
  const open = new Set<net.Socket>();
  const track = (socket: net.Socket): void => {
    open.add(socket);
    socket.on("close", () => { open.delete(socket); });
  };
  const server = http.createServer((request, response) => {
    // A plain-HTTP request names its whole URL. No provider needs one.
    refused.push(request.url ?? "");
    response.writeHead(403).end("blocked by the replay bench");
  });
  server.on("connection", track);
  server.on("connect", (...tunnel: [http.IncomingMessage, net.Socket, Buffer]) => {
    const [request, client, head] = tunnel;
    const target = request.url ?? "";
    client.on("error", () => { /* ignore: the run closed its end; the close handler cleans up */ });
    if (!hosts.some((host) => target === `${host}:443`)) {
      refused.push(target);
      client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }
    const upstream = net.connect(443, target.slice(0, -":443".length));
    track(upstream);
    upstream.on("connect", () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length > 0) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on("error", (error) => {
      console.warn(`[replay-bench] The proxy lost ${target}: ${error.message}`);
      client.destroy();
    });
    client.on("close", () => { upstream.destroy(); });
  });
  await new Promise<void>((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new ProxyAddressError();
  return {
    port: address.port,
    refused,
    close: () => new Promise((resolve) => {
      server.close(() => { resolve(); });
      for (const socket of open) socket.destroy();
    }),
  };
}
