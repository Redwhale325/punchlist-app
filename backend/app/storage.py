import os
import io
import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

BUCKET = os.getenv("S3_BUCKET")
LOCAL_ROOT = "."  # keys look like "uploads/evidence/file.png"

_client = None


def _s3():
    global _client
    if _client is None:
        _client = boto3.client(
            "s3",
            endpoint_url=os.environ["S3_ENDPOINT_URL"],
            aws_access_key_id=os.environ["S3_ACCESS_KEY_ID"],
            aws_secret_access_key=os.environ["S3_SECRET_ACCESS_KEY"],
            region_name=os.getenv("S3_REGION", "auto"),
            config=Config(
                signature_version="s3v4",
                request_checksum_calculation="when_required",
                response_checksum_validation="when_required",
            ),
        )
    return _client


def save(fileobj, key: str, content_type: str | None = None) -> None:
    """Store a file-like object under key (e.g. 'uploads/evidence/x.png')."""
    if BUCKET:
        extra = {"ContentType": content_type} if content_type else {}
        _s3().upload_fileobj(fileobj, BUCKET, key, ExtraArgs=extra)
    else:
        path = os.path.join(LOCAL_ROOT, key)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as out:
            out.write(fileobj.read())


def read(key: str) -> bytes | None:
    """Return the file's bytes, or None if it doesn't exist."""
    if BUCKET:
        try:
            buf = io.BytesIO()
            _s3().download_fileobj(BUCKET, key, buf)
            return buf.getvalue()
        except ClientError:
            return None
    path = os.path.join(LOCAL_ROOT, key)
    if not os.path.isfile(path):
        return None
    with open(path, "rb") as f:
        return f.read()