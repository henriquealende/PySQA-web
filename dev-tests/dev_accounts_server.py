"""The backend with the simulated sign-in providers, to work on the account screens on your own machine (#380, #381).

    cd backend
    DATABASE_URL=postgresql://postgres:secret@localhost:5432/pysqa python ../dev-tests/dev_accounts_server.py

then start the frontend as usual (the Vite proxy points at port 8000) and click *Sign in*: "Google" and "Microsoft" sign
you in at once as two different made-up people. Use http://localhost (Chrome or Firefox), not the machine's network
address: the cookies are Secure. It listens on 127.0.0.1 only and refuses to run on Render.

PYSQA_FAKE_SUBJECT changes who the "Google" button is (a new value is a new account).
"""
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
BACKEND = HERE.parent / "backend"


def main(port: int) -> None:
    if os.environ.get("RENDER"):
        sys.exit("This is a development server with a simulated sign-in: it does not run on Render.")
    if not os.environ.get("DATABASE_URL"):
        sys.exit("Set DATABASE_URL to a local Postgres database (docs/DEPLOYMENT.md, 'Accounts database').")
    sys.path[:0] = [str(BACKEND), str(HERE)]
    os.chdir(BACKEND)
    import uvicorn

    import main as app_module
    from accounts import providers
    from fake_provider import FakeProvider

    subject = os.environ.get("PYSQA_FAKE_SUBJECT", "fake-google")
    providers.register(FakeProvider("google", "Google", {"subject": subject, "email": "ana@example.org", "name": "Ana Teste"}))
    providers.register(FakeProvider("microsoft", "Microsoft",
                                    {"subject": "fake-microsoft", "email": "rui@example.org", "name": "Rui Teste"}))
    uvicorn.run(app_module.app, host="127.0.0.1", port=port)


if __name__ == "__main__":
    main(int(os.environ.get("PORT", "8000")))
