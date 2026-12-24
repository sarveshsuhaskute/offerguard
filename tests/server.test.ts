import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { CheckResponse, SampleProgram } from "../src/server/api.ts";
import { createWebServer } from "../src/server/server.ts";
import { closeZ3 } from "../src/verifier/z3.ts";

const server = createWebServer();
let address = "";

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.close();
  await closeZ3();
});

const readExample = (name: string): string =>
  readFileSync(new URL(`../examples/${name}`, import.meta.url), "utf8");

function post(body: string): Promise<Response> {
  return fetch(`${address}/api/check`, { method: "POST", body });
}

async function check(source: string, timeLimitSeconds = 30): Promise<CheckResponse> {
  const response = await post(JSON.stringify({ source, timeLimitSeconds }));
  expect(response.status).toBe(200);
  return (await response.json()) as CheckResponse;
}

test("an unsafe program gets a bill, the responsible lines and fixes", async () => {
  const { mistakes, phases, result } = await check(readExample("01-campus-tees.offer"));
  expect(mistakes).toEqual([]);
  expect(phases.map(({ title }) => title)).toEqual([
    "Tokens", "AST", "Symbol table", "IR", "Optimized IR", "Generated code", "Three-address code",
    "ARM64 assembly",
  ]);
  expect(result).toMatchObject({ verdict: "UNSAFE", lowestProfit: "-115.00" });
  expect(result?.bill?.rows.at(-1)).toEqual({
    label: "Profit", line: null, amount: "-115.00", isTotal: true,
  });
  expect(result?.responsible.map(({ line }) => line)).toEqual([9, 10, 11]);

  // Using a suggested fix must really give a safe program.
  const fixed = await check(result!.fixes!.items[0]!.source);
  expect(fixed.result).toMatchObject({ verdict: "SAFE", lowestProfit: "20.00", fixes: null });
  expect(fixed.result?.limits).toHaveLength(3);
});

test("mistakes are returned with their position, and without a result", async () => {
  const { mistakes, phases, result } = await check(readExample("bad-meaning.offer"));
  expect(mistakes).toHaveLength(5);
  expect(phases.map(({ title }) => title)).toEqual(["Tokens", "AST", "Symbol table"]);
  expect(result).toBeNull();
});

test("without enough time the result is UNKNOWN", async () => {
  const { result } = await check(readExample("large/large-shop.offer"), 0.001);
  expect(result).toMatchObject({ verdict: "UNKNOWN", lowestProfit: null, bill: null });
});

test("requests at the same time all get their own answer", async () => {
  const answers = await Promise.all(
    ["01-campus-tees.offer", "02-campus-tees-fixed.offer", "09-below-cost.offer"].map((name) =>
      check(readExample(name)),
    ),
  );
  expect(answers.map(({ result }) => result?.lowestProfit)).toEqual(["-115.00", "20.00", "-80.00"]);
});

test("the sample programs are listed", async () => {
  const programs = (await (await fetch(`${address}/api/programs`)).json()) as SampleProgram[];
  const names = programs.map(({ name }) => name);
  expect(names).toContain("01-campus-tees");
  expect(new Set(names).size).toBe(names.length);
});

test("wrong requests are refused", async () => {
  expect((await post("not json")).status).toBe(400);
  expect((await post("null")).status).toBe(400);
  expect((await post('{"source": 5, "timeLimitSeconds": 1}')).status).toBe(400);
  expect((await post('{"source": "", "timeLimitSeconds": 0}')).status).toBe(400);
  expect((await post(`"${"x".repeat(200_001)}"`)).status).toBe(400);
  expect((await fetch(`${address}/..%2f..%2fpackage.json`)).status).toBe(404);
  expect((await fetch(`${address}/missing.js`)).status).toBe(404);
});
