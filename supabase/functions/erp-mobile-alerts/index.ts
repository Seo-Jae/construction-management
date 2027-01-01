import { buildPushPayload } from 'npm:@block65/webcrypto-web-push@2.0.0';
import { makeHandler } from './handler.mjs';

Deno.serve(makeHandler((key: string) => Deno.env.get(key), buildPushPayload));
