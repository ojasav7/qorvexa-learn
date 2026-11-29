import { describe, expect, it } from "vitest";
import { isPublicHttpUrl } from "@/lib/domain/urls";

describe("isPublicHttpUrl", () => {
  it("accepts ordinary public https links", () => {
    expect(isPublicHttpUrl("https://example.com/watch?v=1")).toBe(true);
    expect(isPublicHttpUrl("http://docs.example.org/a/b.pdf")).toBe(true);
  });

  it("rejects every private, loopback and link-local address", () => {
    for (const url of [
      "http://localhost:3000/admin",
      "http://app.localhost/x",
      "http://printer.local/x",
      "http://127.0.0.1/x",
      "http://10.1.2.3/x",
      "http://192.168.0.5/x",
      "http://169.254.169.254/latest/meta-data",
      "http://172.16.4.4/x",
      "http://172.31.255.255/x",
      "http://[::1]/x",
      "http://[fd00::1]/x",
      "http://[fe80::1]/x",
      "http://0.0.0.0/x",
    ]) {
      expect(isPublicHttpUrl(url), url).toBe(false);
    }
  });

  it("rejects non-http schemes and garbage", () => {
    expect(isPublicHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isPublicHttpUrl("file:///etc/passwd")).toBe(false);
    expect(isPublicHttpUrl("data:text/html,<script>")).toBe(false);
    expect(isPublicHttpUrl("not a url")).toBe(false);
    expect(isPublicHttpUrl("")).toBe(false);
  });

  it("does not treat public 172 addresses as private", () => {
    expect(isPublicHttpUrl("http://172.15.0.1/x")).toBe(true);
    expect(isPublicHttpUrl("http://172.32.0.1/x")).toBe(true);
  });
});
