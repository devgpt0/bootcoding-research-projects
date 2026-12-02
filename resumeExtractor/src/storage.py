"""Where resumes come from: local folder, Azure Blob Storage, or AWS S3.

All sources expose the same two methods (`list` and `read`), so switching is one flag (`--source s3`).
"""
import os

SUPPORTED = (".pdf", ".docx", ".doc", ".rtf", ".odt", ".png", ".jpg", ".jpeg", ".tif", ".tiff", ".txt")


class LocalSource:
    def __init__(self, folder):
        self.folder = folder

    def list(self):
        return sorted(f for f in os.listdir(self.folder) if f.lower().endswith(SUPPORTED))

    def read(self, name):
        with open(os.path.join(self.folder, name), "rb") as fh:
            return fh.read()


class AzureBlobSource:
    """Needs:  pip install azure-storage-blob
    Auth: AZURE_STORAGE_CONNECTION_STRING env var."""

    def __init__(self, container, prefix=""):
        from azure.storage.blob import BlobServiceClient  # imported lazily so local testing needs no Azure SDK

        conn = os.environ["AZURE_STORAGE_CONNECTION_STRING"]
        self.client = BlobServiceClient.from_connection_string(conn).get_container_client(container)
        self.prefix = prefix

    def list(self):
        return sorted(b.name for b in self.client.list_blobs(name_starts_with=self.prefix)
                      if b.name.lower().endswith(SUPPORTED))

    def read(self, name):
        return self.client.download_blob(name).readall()


class S3Source:
    """Read resumes from AWS S3.

    Needs:  pip install boto3
    Auth: AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, optional AWS_SESSION_TOKEN,
          AWS_REGION / AWS_DEFAULT_REGION, or AWS_PROFILE (via env / .env / AWS config).
    """

    def __init__(self, bucket=None, prefix=None, region_name=None, endpoint_url=None):
        import boto3  # imported lazily so local testing needs no AWS SDK
        from botocore.config import Config

        raw_bucket = (bucket or os.environ.get("S3_BUCKET") or os.environ.get("AWS_S3_BUCKET") or "").strip()
        if raw_bucket.startswith("s3://"):
            raw_bucket = raw_bucket[5:].strip("/")

        if not raw_bucket:
            raise ValueError("S3 bucket is required. Pass --bucket or set S3_BUCKET in .env.")

        self.bucket = raw_bucket
        configured_prefix = prefix if prefix is not None else os.environ.get("S3_PREFIX", "")
        self.prefix = configured_prefix.strip().lstrip("/")

        region = region_name or os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION")
        endpoint = endpoint_url or os.environ.get("AWS_S3_ENDPOINT_URL")
        profile = os.environ.get("AWS_PROFILE")

        session_kwargs = {"profile_name": profile} if profile else {}
        session = boto3.Session(**session_kwargs)
        client_kwargs = {
            "config": Config(connect_timeout=15, read_timeout=300, retries={"max_attempts": 3}),
        }
        if region:
            client_kwargs["region_name"] = region
        if endpoint:
            client_kwargs["endpoint_url"] = endpoint
        self.client = session.client("s3", **client_kwargs)

    def list(self):
        paginator = self.client.get_paginator("list_objects_v2")
        keys = []
        request = {"Bucket": self.bucket}
        if self.prefix:
            request["Prefix"] = self.prefix
        for page in paginator.paginate(**request):
            for obj in page.get("Contents", []):
                key = obj["Key"]
                if not key.endswith("/") and key.lower().endswith(SUPPORTED):
                    keys.append(key)
        return sorted(keys)

    def read(self, name):
        response = self.client.get_object(Bucket=self.bucket, Key=name)
        return response["Body"].read()
