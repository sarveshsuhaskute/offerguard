// Calls to the OfferGuard server.
import type { CheckRequest, CheckResponse, SampleProgram } from "../../src/server/api.ts";

export async function loadPrograms(): Promise<SampleProgram[]> {
  return readJson(await fetch("/api/programs"));
}

export async function checkProgram(request: CheckRequest): Promise<CheckResponse> {
  const response = await fetch("/api/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  return readJson(response);
}

async function readJson<Data>(response: Response): Promise<Data> {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}
