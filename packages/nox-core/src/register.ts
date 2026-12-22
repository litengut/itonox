/**
 * Type registration: the app augments this interface (see packages/nox/src/app/register.ts)
 * so package code sees the real bridge type without importing the app.
 */
export interface Register {}

export type Appearance = "light" | "dark";
export type AppBridge = Register extends { bridge: infer B } ? B : never;
