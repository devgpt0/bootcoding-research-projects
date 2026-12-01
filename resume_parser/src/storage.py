"""Where resumes come from. Testing = local folder. Production = Azure Blob Storage.

Both sources expose the same two methods, so switching is one flag (--source azure).
"""
import os

SUPPORTED = (".pdf", ".docx", ".doc", ".rtf", ".odt", ".png", ".jpg", ".jpeg", ".txt")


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
