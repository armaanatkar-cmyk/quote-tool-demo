"""Local stealth page fetcher: the agent's default way to search and read pages on a local install.

Uses Scrapling's strongest browser mode (AsyncStealthySession) with its anti-fingerprinting options on,
except Cloudflare challenge solving, which is deliberately left off.
The Node app starts this once (src/stealth.mjs) and sends one JSON line per page: {"id": 1, "url": "https://..."}.
It answers one JSON line: {"id": 1, "status": 200, "url": "<final url>", "body": "<html>"} or {"id": 1, "error": "..."}.
One browser stays open, with a saved profile, and reads up to PAGES tabs at once.

Never runs on Vercel. Getting past a store's bot protection goes against its terms of use:
this is a school-project experiment; keep it personal and low-volume.
"""
import asyncio
import json
import os
import shutil
import sys

from scrapling.fetchers import AsyncStealthySession

MAX_BYTES = 4_000_000
PAGES = max(1, min(3, int(os.environ.get("STEALTH_MAX_PAGES", "3"))))
PROFILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".data", "stealth-profile")
CHROME_PATHS = ("/Applications/Google Chrome.app", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe")


def has_real_chrome():
    return any(os.path.exists(p) for p in CHROME_PATHS) or any(shutil.which(n) for n in ("google-chrome", "google-chrome-stable"))


def reply(message):
    sys.stdout.write(json.dumps(message) + "\n")
    sys.stdout.flush()


async def read_page(session, limit, request):
    rid = request.get("id")
    async with limit:
        try:
            page = await session.fetch(request["url"])
            body = page.html_content or ""
            if len(body) > MAX_BYTES:
                return reply({"id": rid, "error": "Page exceeds size limit"})
            reply({"id": rid, "status": page.status, "url": page.url, "body": body})
        except Exception as error:  # report and keep serving; one bad page must not stop research
            reply({"id": rid, "error": f"{type(error).__name__}: {error}"[:300]})


async def main():
    os.makedirs(PROFILE, exist_ok=True)
    options = dict(
        max_pages=PAGES,
        headless=True,
        real_chrome=has_real_chrome(),  # a genuine installed Chrome is harder to tell apart than a bundled one
        user_data_dir=PROFILE,          # returning-visitor cookies and storage between quotes
        hide_canvas=True,               # noise on canvas reads defeats canvas fingerprinting
        block_webrtc=True,              # no local IP leak through WebRTC
        allow_webgl=True,               # many bot walls flag browsers without WebGL
        google_search=True,             # arrive with a Google referrer, like a shopper
        load_dom=True,                  # let page scripts finish (prices are often rendered by JS)
        network_idle=False,             # store sites never go quiet (trackers); waiting for it wastes the budget
        disable_resources=True,         # skip images, fonts and media: pages load several times faster
        block_ads=True,
        locale="en-CA",
        timeout=20000,
        retries=1,
        solve_cloudflare=False,         # never auto-solve challenges
    )
    limit = asyncio.Semaphore(PAGES)
    loop = asyncio.get_running_loop()
    reader = asyncio.StreamReader()
    await loop.connect_read_pipe(lambda: asyncio.StreamReaderProtocol(reader), sys.stdin)
    try:
        session = AsyncStealthySession(**options)
        await session.start()
    except Exception:
        # The saved profile is locked when another app instance is running: use a throwaway one.
        options.pop("user_data_dir")
        session = AsyncStealthySession(**options)
        await session.start()
    try:
        reply({"ready": True, "realChrome": options["real_chrome"], "pages": PAGES, "savedProfile": "user_data_dir" in options})
        tasks = set()
        while line := await reader.readline():
            try:
                request = json.loads(line)
            except ValueError:
                continue
            task = asyncio.create_task(read_page(session, limit, request))
            tasks.add(task)
            task.add_done_callback(tasks.discard)
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
    finally:
        await session.close()


if __name__ == "__main__":
    asyncio.run(main())
