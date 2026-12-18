#!/usr/bin/env python3
"""Render still frames of the game in headless Chrome so you can LOOK at your work.

Usage (from the repo root):
    python3 tools/shot.py hero=t=4 sink="t=5.2&aim=999&fire=1&prehit=3&nohud"

Each argument is name=querystring. `still` is added for you. Frames land in shots/<name>.png.
The page steps the simulation from t=0 to `t` at 30 Hz without drawing, then draws once,
so a frame at t=5 shows exactly what a player would see 5 s in (particles are random).

Needs: pip install playwright && python3 -m playwright install chromium
(or pass --chrome /path/to/chrome). Uses software WebGL (SwiftShader): slow but faithful.
"""
import argparse, asyncio, functools, http.server, os, threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def serve(port):
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    h.log_message = lambda *a, **k: None
    http.server.ThreadingHTTPServer(('127.0.0.1', port), h).serve_forever()

async def main(args):
    from playwright.async_api import async_playwright
    threading.Thread(target=serve, args=(args.port,), daemon=True).start()
    os.makedirs(os.path.join(ROOT, 'shots'), exist_ok=True)
    async with async_playwright() as p:
        kw = dict(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        if args.chrome: kw['executable_path'] = args.chrome
        b = await p.chromium.launch(**kw)
        pg = await b.new_page(viewport={'width': args.width, 'height': args.height})
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        for spec in args.shots:
            name, q = spec.split('=', 1)
            await pg.goto(f'http://127.0.0.1:{args.port}/index.html?still&{q}')
            await pg.wait_for_function('window.__ready === true', timeout=240000)
            out = os.path.join(ROOT, 'shots', f'{name}.png')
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
    asyncio.run(main(ap.parse_args()))
