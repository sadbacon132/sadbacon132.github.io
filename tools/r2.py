"""Upload files to Cloudflare R2 (S3-compatible API) using only Python's standard library.

Settings live in r2.json at the top of the site folder. That file is git-ignored,
so the keys never end up on GitHub.
"""
import hashlib
import hmac
import http.client
import json
import mimetypes
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "r2.json"
FIELDS = ("account_id", "access_key_id", "secret_access_key", "bucket", "public_url")

mimetypes.add_type("application/x-apple-diskimage", ".dmg")
mimetypes.add_type("image/heic", ".heic")
mimetypes.add_type("image/webp", ".webp")


def load_config():
    """The R2 settings, or None if r2.json is missing or not filled in yet."""
    try:
        cfg = json.loads(CONFIG.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return None
    cfg = {k: str(cfg.get(k, "")).strip() for k in FIELDS}
    if not all(cfg.values()):
        return None
    cfg["public_url"] = cfg["public_url"].rstrip("/")
    if not cfg["public_url"].startswith("http"):
        cfg["public_url"] = "https://" + cfg["public_url"]
    return cfg


def _sign(key, msg):
    return hmac.new(key, msg.encode(), hashlib.sha256).digest()


def _request(cfg, method, key, extra_headers=None, body_path=None):
    host = f"{cfg['account_id']}.r2.cloudflarestorage.com"
    uri = "/" + quote(cfg["bucket"]) + "/" + quote(key, safe="/-_.~")
    now = datetime.now(timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    day = now.strftime("%Y%m%d")
    scope = f"{day}/auto/s3/aws4_request"

    headers = {"host": host, "x-amz-content-sha256": "UNSIGNED-PAYLOAD", "x-amz-date": amz_date}
    if body_path is not None:
        headers["content-length"] = str(body_path.stat().st_size)
    for k, v in (extra_headers or {}).items():
        headers[k.lower()] = v
    names = sorted(headers)
    canonical = "\n".join([
        method, uri, "",
        "".join(f"{n}:{headers[n].strip()}\n" for n in names),
        ";".join(names),
        "UNSIGNED-PAYLOAD",
    ])
    to_sign = "\n".join(["AWS4-HMAC-SHA256", amz_date, scope, hashlib.sha256(canonical.encode()).hexdigest()])
    k = _sign(_sign(_sign(_sign(("AWS4" + cfg["secret_access_key"]).encode(), day), "auto"), "s3"), "aws4_request")
    signature = hmac.new(k, to_sign.encode(), hashlib.sha256).hexdigest()
    headers["authorization"] = (f"AWS4-HMAC-SHA256 Credential={cfg['access_key_id']}/{scope}, "
                                f"SignedHeaders={';'.join(names)}, Signature={signature}")

    conn = http.client.HTTPSConnection(host, timeout=900)
    conn.putrequest(method, uri, skip_host=True, skip_accept_encoding=True)
    for n, v in headers.items():
        conn.putheader(n, v)
    conn.endheaders()
    if body_path is not None:
        with open(body_path, "rb") as f:
            while True:
                chunk = f.read(1024 * 1024)
                if not chunk:
                    break
                conn.send(chunk)  # streamed, so big DMGs don't fill up memory
    resp = conn.getresponse()
    data = resp.read()
    conn.close()
    return resp.status, data


def upload_file(cfg, path, key, download_name=None):
    """Upload a file and return its public web address."""
    headers = {"content-type": mimetypes.guess_type(path.name)[0] or "application/octet-stream",
               "cache-control": "public, max-age=31536000"}
    if download_name:
        headers["content-disposition"] = f'attachment; filename="{download_name}"'
    status, data = _request(cfg, "PUT", key, headers, body_path=path)
    if status != 200:
        raise RuntimeError(f"Uploading to R2 failed ({status}): {data[:300].decode(errors='replace')}")
    return f"{cfg['public_url']}/{quote(key, safe='/-_.~')}"


def check(cfg):
    """Make sure the settings work: upload and read back a tiny test file."""
    import tempfile
    import urllib.request
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "editor-test.txt"
        p.write_text("ok")
        url = upload_file(cfg, p, "editor-test.txt")
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (site editor check)"})
    with urllib.request.urlopen(req, timeout=30) as r:
        public_ok = r.read() == b"ok"
    status, _ = _request(cfg, "DELETE", "editor-test.txt")
    return url, public_ok, status in (200, 204)


if __name__ == "__main__":
    cfg = load_config()
    if not cfg:
        raise SystemExit("r2.json isn't filled in yet.")
    url, public_ok, deleted = check(cfg)
    print("Upload: ok")
    print("Public address works:" , "yes" if public_ok else f"NO ({url})")
    print("Clean-up:", "ok" if deleted else "couldn't delete the test file")
