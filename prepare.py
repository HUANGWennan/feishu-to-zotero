"""Build an offline Zotero import batch from Feishu mindnote links or local data."""

import argparse, collections, html, json, os, re, subprocess
from pathlib import Path
from urllib.parse import urlsplit

H = lambda value: html.escape(str(value or ""), quote=True)


def valid(key):
    if not isinstance(key, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{12,60}", key):
        raise ValueError("Invalid document or media ID")
    return key


def text_runs(rs):
    out = []
    for r in rs or []:
        raw = r.get("text") or {}
        link = r.get("link") or {}
        if not isinstance(raw, dict):
            raw = {"content": raw}
        if not isinstance(link, dict):
            link = {"url": link}
        s = H(
            raw.get("content")
            or link.get("content")
            or link.get("title")
            or r.get("content")
            or link.get("url")
            or raw.get("url")
        ).replace("\n", "<br>")
        u = link.get("url") or raw.get("url")
        if u and urlsplit(u).scheme in ("http", "https"):
            s = f'<a href="{H(u)}">{s or H(u)}</a>'
        st = r.get("style") or {}
        for tag, k in [
            ("strong", "bold"),
            ("em", "italic"),
            ("u", "underline"),
            ("s", "strikethrough"),
        ]:
            if st.get(k):
                s = f"<{tag}>{s}</{tag}>"
        out.append(s)
    return "".join(out)


def md_math(s):
    m = re.fullmatch(
        r"^\s*\$\$(.*?)\$\$\s*$", html.unescape(s).replace("<br>", "\n"), flags=re.S
    )
    return (
        '<pre class="math">$$' + H(m[1].strip()) + "$$</pre>"
        if m
        else "<p>" + s + "</p>"
    )


def mime(f):
    if not f.exists():
        return None
    with f.open("rb") as x:
        b = x.read(20)
    if b.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if b.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    return None


def render_map(folder, source, title, nodes):
    token = valid(urlsplit(source).path.split("/")[-1])
    ns = nodes
    if not ns:
        raise ValueError("Empty map")
    mp = {n["node_id"]: n for n in ns}
    if len(mp) != len(ns):
        raise ValueError("Duplicate node IDs")
    kids = collections.defaultdict(list)
    for n in ns:
        kids[n.get("parent_id") if n.get("parent_id") in mp else None].append(n)
    seen = set()
    imgs = {}
    missing = set()

    def render(n, depth=0):
        i = n["node_id"]
        if i in seen:
            raise ValueError("cycle " + i)
        seen.add(i)
        s = text_runs(n.get("texts"))
        desc = text_runs(n.get("notes"))
        images = []
        for a in n.get("images") or []:
            key = a.get("token")
            if not key:
                raise ValueError("Missing media ID")
            f = folder / "media" / valid(key)
            mimeType = mime(f)
            if not mimeType:
                missing.add(key)
                continue
            imgs[key] = mimeType
            try:
                width = str(min(1000, max(20, round(float(a.get("width") or 400)))))
            except ValueError:
                width = "400"
            images.append(
                '<p><img data-attachment-key="FEISHU-'
                + key
                + '" width="'
                + width
                + '" alt="飞书原图"></p>'
            )
        body = ("".join(images)) + (md_math(desc) if desc else "")
        if n.get("finish") and s:
            s = "<s>" + s + "</s>"
        if depth < 5:
            h = depth + 2
            return (
                (
                    f'<h{h} id="{H("outline-" + str(i))}">{s}</h{h}>'
                    if s.strip() or not body
                    else f'<h{h} id="{H("outline-" + str(i))}">图示或说明</h{h}>'
                )
                + body
                + (
                    "".join(render(v, depth + 1) for v in kids[i])
                    if depth < 4
                    else "<ul>"
                    + "".join(render(v, depth + 1) for v in kids[i])
                    + "</ul>"
                    if kids[i]
                    else ""
                )
            )
        return (
            f'<li><p id="{H("outline-" + str(i))}">{s}</p>'
            + body
            + (
                "<ul>" + "".join(render(v, depth + 1) for v in kids[i]) + "</ul>"
                if kids[i]
                else ""
            )
            + "</li>"
        )

    body = "".join(render(n) for n in kids[None])
    if missing or len(seen) != len(ns):
        raise ValueError("Missing images or unreachable nodes")
    markup = (
        '<div data-schema-version="9"><h1>'
        + H(title)
        + '</h1><p><a href="'
        + H(source)
        + '">飞书原图</a></p>'
        + body
        + "</div>"
    )
    return dict(token=token, title=title, html=markup, images=imgs, nodes=len(ns))


def prepare(folder, entries, cli=None):
    folder = folder.resolve()
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    for name in ("maps", "media"):
        (folder / name).mkdir(mode=0o700, exist_ok=True)
    if (folder / "batch.json").exists() or (folder / "completed.json").exists():
        raise ValueError("Choose a fresh batch directory")
    result = []
    seen = set()
    for entry in entries:
        u = urlsplit(entry["url"])
        if u.scheme != "https" or not re.fullmatch(
            r"(?:[a-zA-Z0-9-]+\.)+(?:feishu\.cn|larksuite\.com)", u.netloc
        ):
            raise ValueError("Expected Feishu or Lark HTTPS link")
        path = u.path.rstrip("/")
        if not re.fullmatch("/mindnotes/[a-zA-Z0-9_-]+", path):
            raise ValueError("Expected /mindnotes/ link")
        token = valid(path.split("/")[-1])
        if token in seen:
            raise ValueError("Repeated mindnote")
        seen.add(token)
        data = folder / "maps" / (token + ".json")
        if cli:
            response = subprocess.run(
                cli
                + [
                    "mindnotes",
                    "nodes",
                    "list",
                    "--mindnote-id",
                    token,
                    "--as",
                    "user",
                ],
                cwd=folder,
                capture_output=True,
                check=True,
                timeout=120,
            )
            payload = json.loads(response.stdout)["data"]
            if payload.get("has_more"):
                raise ValueError("Incomplete map, use offline mode with all nodes")
            data.write_text(json.dumps(payload))
        nodes = json.loads(data.read_text(encoding="utf-8"))["nodes"]
        if cli:
            for key in {
                valid(img["token"]) for n in nodes for img in n.get("images") or []
            }:
                dest = Path("media") / key
                if not (folder / dest).exists():
                    subprocess.run(
                        cli
                        + [
                            "api",
                            "GET",
                            "/open-apis/drive/v1/medias/" + key + "/download",
                            "--output",
                            str(dest),
                            "--as",
                            "user",
                        ],
                        cwd=folder,
                        check=True,
                        timeout=90,
                    )
        title = entry["title"].strip()
        if not title:
            raise ValueError("Missing title")
        result.append(render_map(folder, "https://" + u.netloc + path, title, nodes))
    if not result:
        raise ValueError("Empty list")
    with (folder / "batch.json").open("x", encoding="utf-8") as out:
        json.dump({"notes": result}, out, ensure_ascii=False)
    return result


if __name__ == "__main__":
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("inventory", type=Path)
    p.add_argument("folder", type=Path)
    p.add_argument("--fetch", action="store_true")
    p.add_argument("--cli", default="lark-cli")
    p.add_argument("--profile")
    args = p.parse_args()
    cli = [args.cli] + (["--profile", args.profile] if args.profile else [])
    rows = prepare(
        args.folder,
        json.loads(args.inventory.read_text(encoding="utf-8")),
        cli if args.fetch else None,
    )
    print(
        len(rows),
        "notes",
        sum(r["nodes"] for r in rows),
        "nodes",
        sum(len(r["images"]) for r in rows),
        "images",
    )
    print(args.folder.resolve())
