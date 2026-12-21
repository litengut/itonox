/**
 * Type registration: the app augments this interface (see packages/nox/src/app/register.ts)
 * so package code sees the real store and bridge types without importing the app.
 */
export interface Register {}

export type Appearance = "light" | "dark";
export type AppStore = Register extends { store: infer S } ? S : never;
export type AppBridge = Register extends { bridge: infer B } ? B : never;
