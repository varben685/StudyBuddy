import os
from collections import Counter
from langchain_community.document_loaders import PyPDFLoader
from langchain.text_splitter import RecursiveCharacterTextSplitter
from langchain_community.vectorstores import Chroma
from langchain_google_genai import GoogleGenerativeAIEmbeddings
from dotenv import load_dotenv

load_dotenv()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
if not GEMINI_API_KEY:
    raise ValueError("A GEMINI_API_KEY nincs beállítva a környezeti változókban.")

EMBEDDING_MODEL = "models/embedding-001"


def find_common_headers(raw_documents, threshold=0.95, sample_lines=2):
    """
    Fejléc/lábléc jellegű szövegek keresése.
    Trükk: oldal tetejéről + aljáról veszünk pár sort, mert ott a leggyakoribb a zaj.
    """
    potential_noise = []

    for doc in raw_documents:
        lines = [s.strip() for s in doc.page_content.splitlines() if s.strip()]
        if not lines:
            continue

        head = lines[:sample_lines]
        tail = lines[-sample_lines:] if len(lines) >= sample_lines else lines
        candidates = head + tail

        # túl hosszú sorok nem tipikus header/footer
        for c in candidates:
            c = c[:120].strip()
            if c:
                potential_noise.append(c)

    frequency = Counter(potential_noise)
    num_pages = max(1, len(raw_documents))

    noise_to_remove = [
        text for text, count in frequency.items()
        if (count / num_pages) >= threshold and 5 < len(text) < 120
    ]

    return noise_to_remove


def clean_document_content(documents):
    """
    Tisztítja a dokumentumokat:
    - dinamikus fejléc/lábléc törlés
    - fix PDF artefaktok törlése
    - whitespace normalizálás
    """
    if not documents:
        return []

    noise_keywords = find_common_headers(documents)
    print(f"   -> Dinamikusan azonosított zaj (eltávolítandó részek): {noise_keywords}")

    cleaned_documents = []
    for doc in documents:
        content = doc.page_content or ""

        for keyword in noise_keywords:
            content = content.replace(keyword, " ")

        # fix artefakt
        content = content.replace("○○○○○○○○○○○○○○○○○", " ")

        # whitespace normalizálás
        lines = [s.strip() for s in content.splitlines() if s.strip()]
        content = "\n".join(lines)

        # túl rövid -> kuka
        if len(content) > 20:
            doc.page_content = content
            cleaned_documents.append(doc)

    return cleaned_documents


def index_pdf(pdf_path: str, collection_name: str) -> Chroma:
    print(f"1. Betöltöm a PDF-et: {pdf_path}")
    loader = PyPDFLoader(pdf_path)
    documents = loader.load()

    documents = clean_document_content(documents)
    if not documents:
        raise ValueError("A tisztítás után a dokumentum nem tartalmaz érdemi szöveget.")

    print("2. A szöveg darabolása kisebb részekre.")
    text_splitter = RecursiveCharacterTextSplitter(
        chunk_size=380,
        chunk_overlap=70,
        length_function=len,
        separators=["\n\n", "\n", ". ", " ", ""],
    )
    chunks = text_splitter.split_documents(documents)
    print(f"   -> Létrehozott darabok száma: {len(chunks)}")

    print("3. Beágyazások létrehozása a GoogleGenerativeAIEmbeddings segítségével.")
    embeddings = GoogleGenerativeAIEmbeddings(model=EMBEDDING_MODEL, google_api_key=GEMINI_API_KEY)

    print(f"4. Betöltöm a darabokat a ChromaDB-be '{collection_name}' névvel.")
    vectorstore = Chroma.from_documents(
        documents=chunks,
        embedding=embeddings,
        collection_name=collection_name,
        persist_directory="./chroma_db",
    )

    print("   -> Indexelés sikeresen befejeződött.")
    return vectorstore
