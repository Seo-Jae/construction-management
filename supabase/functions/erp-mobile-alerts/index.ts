import { makeHandler } from './handler.mjs';

Deno.serve(makeHandler((key: string) => Deno.env.get(key)));
