/**
 * MV3 service worker entry point. Per ARCHITECTURE.md §3.3, this worker
 * routes validated messages and handles short-lived lifecycle events; it
 * must not own long-running transfer execution because the browser can
 * suspend it at any time.
 */
import { registerMessageRouter } from "./message-router";

registerMessageRouter();
