// 使用本机浏览器、真实本地媒体和模拟 Tauri IPC。
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const executablePath = process.env.BROWSER_EXECUTABLE;
assert(executablePath, "请通过 BROWSER_EXECUTABLE 指定已安装的 Chrome");
const mediaDir = await mkdtemp(join(tmpdir(), "hghub-watch-progress-"));
let vite, browser;
try {
  execFileSync(process.env.FFMPEG_PATH || "ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=s=64x64:r=5",
    "-t", "140", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    join(mediaDir, "watch-progress-fixture.mp4"),
  ], { timeout: 30000 });
  vite = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    publicDir: mediaDir,
    server: { host: "127.0.0.1", port: 0 },
  });
  await vite.listen();
  const origin = vite.resolvedUrls.local[0];
  browser = await chromium.launch({ executablePath, headless: true });
  // 测试浏览器使用 Windows 的 HTTP 代理形式，由 Playwright 转到本地 Vite。
  const page = await browser.newPage({
    viewport: { width: 900, height: 700 },
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => new URL(route.request().url()).origin === new URL(origin).origin
    ? route.continue() : route.abort());
  await page.route("http://hg.localhost/seg?u=watch-progress-fixture.mp4", (route) => route.fulfill({
    status: 302,
    headers: { location: new URL("watch-progress-fixture.mp4", origin).href },
  }));

  const favs = Array.from({ length: 50 }, (_, i) => i + 1);
  const history = [
    { id: 1, ep: 3, t: 120, dur: 140, at: 10 },
    { id: 3, ep: 3, t: 60, dur: 140, at: 9 },
    { id: 4, ep: 2, t: 80, dur: 140, at: 8 },
    { id: 5, ep: 2, t: 138, dur: 140, at: 7 },
  ];
  await page.addInitScript(({ favs, history }) => {
    localStorage.setItem("hghub_app_v1", JSON.stringify({ favs, history }));
  }, { favs, history });
  const openFixture = (feed = "") => page.goto(`${origin}tests/watch-progress.html?feed=${feed}`);
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem("hghub_app_v1")).history);
  const calls = () => page.evaluate(() => window.watchProgressFixture.plays);
  const cards = page.locator(".grid button");
  const card = (id) => cards.filter({ has: page.getByText(`测试短剧 ${id}`, { exact: true }) });
  const untilTime = (time) => page.waitForFunction((time) => {
    const video = document.querySelector("video");
    return video && !video.seeking && video.currentTime >= time;
  }, time);
  const leave = async () => {
    await page.getByRole("button", { name: "退出测试播放器" }).click();
    await page.locator("video").waitFor({ state: "detached" });
  };
  const direct = async (ids) => {
    await openFixture(ids);
    await page.getByRole("button", { name: "打开测试播放器" }).click();
  };
  const scrollBottom = () => page.locator(".scroll-y").evaluate((el) => { el.scrollTop = el.scrollHeight; });
  const assertCardOrder = async (last) => {
    assert.deepEqual(await cards.locator(".clamp-2").allTextContents(),
      favs.filter((id) => id <= last && id !== 13).map((id) => `测试短剧 ${id}`));
  };

  await openFixture();
  await card(24).waitFor();
  assert.equal(await card(1).getByText("第 3 集 · 2:00", { exact: true }).count(), 1);
  assert.equal(await card(2).getByText(/第 .* 集/).count(), 0);
  await assertCardOrder(24);
  assert.equal(await page.evaluate(() => window.watchProgressFixture.details.length), 24);
  await scrollBottom();
  await card(48).waitFor();
  await assertCardOrder(48);
  await scrollBottom();
  await card(50).waitFor();
  await assertCardOrder(50);
  assert.equal(await page.evaluate(() => window.watchProgressFixture.maxPending), 6);
  await page.getByRole("button", { name: "观看历史", exact: true }).click();
  assert.equal(await card(50).count(), 0);
  await card(5).waitFor();
  assert.deepEqual(await cards.locator(".clamp-2").allTextContents(), history.map(({ id }) => `测试短剧 ${id}`));
  console.log("通过：收藏角标、分页顺序、并发上限、失败跳过和标签切换");

  await page.getByRole("button", { name: "我的收藏", exact: true }).click();
  await card(1).click();
  await untilTime(120);
  assert.deepEqual(await calls(), [{ id: 1, ep: 3 }]);
  await leave();
  assert.deepEqual(await state(), history);
  console.log("通过：收藏入口续播，续播跳转没有提前写入历史");

  await direct("1,4");
  await untilTime(120.2);
  assert.deepEqual(await calls(), [{ id: 1, ep: 3 }]);
  await page.locator(".snap-y").evaluate((el) => { el.scrollTop = el.clientHeight; });
  await page.waitForFunction(() => window.watchProgressFixture.plays.length === 2);
  await untilTime(80.2);
  assert.deepEqual(await calls(), [{ id: 1, ep: 3 }, { id: 4, ep: 2 }]);
  await page.locator(".snap-y").evaluate((el) => { el.scrollTop = 0; });
  await page.waitForFunction(() => {
    const video = document.querySelector("video");
    return video && video.currentTime > 0.2 && video.currentTime < 4;
  });
  await leave();
  assert.deepEqual(await state(), history);
  console.log("通过：普通入口和滑入其他剧都续播，同一集只续播一次");

  await direct("3");
  await untilTime(0.25);
  assert.deepEqual(await calls(), [{ id: 3, ep: 1 }]);
  await leave();
  assert.deepEqual(await state(), history);
  await direct("5");
  await untilTime(0.25);
  assert(await page.locator("video").evaluate((video) => video.currentTime < 5));
  assert.deepEqual(await calls(), [{ id: 5, ep: 2 }]);
  await leave();
  assert.deepEqual(await state(), history);
  console.log("通过：下架集数回退第 1 集，接近片尾从本集开头播放");

  await direct("2");
  await untilTime(0.25);
  await page.locator("video").evaluate((video) => { video.currentTime = 100; });
  await untilTime(100.2);
  await leave();
  assert.deepEqual(await state(), history);
  console.log("通过：未看够 5 秒的新剧即使手动跳进度也不入历史");

  await direct("3");
  await untilTime(4);
  assert.deepEqual(await state(), history);
  await page.waitForFunction(() => {
    const [entry] = JSON.parse(localStorage.getItem("hghub_app_v1")).history;
    return entry.id === 3 && entry.ep === 1 && entry.t >= 5;
  });
  await untilTime(6.3);
  await leave();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("hghub_app_v1")).history[0].t >= 6);
  assert.deepEqual(errors, []);
  console.log("通过：看够 5 秒才覆盖旧集数，退出时补存最新位置");
} finally {
  await browser?.close();
  await vite?.close();
  await rm(mediaDir, { recursive: true, force: true });
}
