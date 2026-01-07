FROM python:3.9-slim

WORKDIR /app

# Rendszerfüggőségek (néha a ChromaDB-nek szüksége van rá)
RUN apt-get update && apt-get install -y build-essential && rm -rf /var/lib/apt/lists/*

# Függőségek telepítése
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# A kód másolása
COPY . .

# Port megnyitása
EXPOSE 8000

# Indítás
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]