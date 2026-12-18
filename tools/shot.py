#!/usr/bin/env python3
"""Render still frames of the game in headless Chrome so you can LOOK at your work.

Usage (from the repo root):
    python3 tools/shot.py hero=t=4 sink="t=5.2&aim=999&fire=1&prehit=3&nohud"

Each argument is name=querystring. `still` is added for you. Frames land in shots/<name>.png.
The page steps the simulation from t=0 to `t` at 30 Hz without drawing, then draws once,
so a frame at t=5 shows exactly what a player would see 5 s in (particles are random).

Needs: pip install playwright && python3 -m playwright install chromium
(or pass --chrome /path/to/chrome). Uses software WebGL (SwiftShader): slow but faithful.

--seed N replaces Math.random with a seeded PRNG so particles repeat exactly: use it to
compare frames before and after a refactor (see tools/diff.py). --out DIR writes to shots/DIR/.
"""
import argparse, asyncio, functools, http.server, os, threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def serve(port):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    h = functools.partial(Quiet, directory=ROOT)
    http.server.ThreadingHTTPServer(('127.0.0.1', port), h).serve_forever()

async def main(args):
    from playwright.async_api import async_playwright
    threading.Thread(target=serve, args=(args.port,), daemon=True).start()
    outdir = os.path.join(ROOT, 'shots', args.out or '')
    os.makedirs(outdir, exist_ok=True)
    async with async_playwright() as p:
        kw = dict(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        if args.chrome: kw['executable_path'] = args.chrome
        b = await p.chromium.launch(**kw)
        pg = await b.new_page(viewport={'width': args.width, 'height': args.height})
        if args.seed is not None:
            # mulberry32, reseeded on every page load so each shot starts from the same sequence
            await pg.add_init_script(f'''(() => {{ let a = {args.seed} >>> 0;
              Math.random = () => {{ a = (a + 0x6D2B79F5) >>> 0; let t = a;
                t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }}; }})();''')
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        for spec in args.shots:
            name, q = spec.split('=', 1)
            await pg.goto(f'http://127.0.0.1:{args.port}/index.html?still&{q}')
            await pg.wait_for_function('window.__ready === true', timeout=240000)
            out = os.path.join(outdir, f'{name}.png')
            await pg.screenshot(path=out)
            print('wrote', out)
        for e in errors:
            if 'favicon' not in e: print('PAGE ERROR:', e)
        await b.close()

if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('shots', nargs='+')
    ap.add_argument('--width', type=int, default=1600)
    ap.add_argument('--height', type=int, default=900)
    ap.add_argument('--port', type=int, default=8765)
    ap.add_argument('--chrome', default=None)
    ap.add_argument('--seed', type=int, default=None)
    ap.add_argument('--out', default=None)
    asyncio.run(main(ap.parse_args()))
