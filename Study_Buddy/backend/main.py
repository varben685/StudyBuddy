import os
import shutil
from typing import Dict, Any, List
import re
import unicodedata
import json
import time
import tempfile

# FastAPI és segédkönyvtárak
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv

# LangChain alapkönyvtárak
from langchain_community.vectorstores import Chroma
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain.chains import RetrievalQA

# PDF Loader
from langchain_community.document_loaders import PyPDFLoader

# Saját logika
from rag_indexer import index_pdf, clean_document_content

# --- Konfiguráció és Inicializálás ---
load_dotenv()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
if not GEMINI_API_KEY:
    raise ValueError("A GEMINI_API_KEY nincs beállítva a környezeti változókban.")

app = FastAPI()

# Engedélyezzük a CORS-t
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

active_sessions: Dict[str, Dict[str, Any]] = {}

# Egyszerű memória/életciklus kontrol, hogy ne nőjön végtelenre a RAM
SESSION_TTL_SECONDS = 60 * 60  # 1 óra
MAX_SESSIONS = 25


# --- Pydantic Modellek ---
class ChatRequest(BaseModel):
    session_id: str
    message: str


class SourceDocument(BaseModel):
    content: str
    page: str
    source: str


class ChatResponse(BaseModel):
    response: str
    source_documents: List[SourceDocument] = []


class Section(BaseModel):
    title: str
    focus_points: List[str]

# --- GLOBÁLIS SEGÉDFÜGGVÉNYEK ---

def _now_ts() -> float:
    return time.time()


def cleanup_sessions():
    """
    Egyszerű session takarítás:
    - TTL: régi sessionök kuka
    - LIMIT: ha túl sok van, a legrégebbieket dobjuk
    """
    if not active_sessions:
        return

    now = _now_ts()

    # 1) TTL
    expired = []
    for sid, data in active_sessions.items():
        created = data.get("created_at", now)
        if now - created > SESSION_TTL_SECONDS:
            expired.append(sid)

    for sid in expired:
        active_sessions.pop(sid, None)

    # 2) Limit
    if len(active_sessions) > MAX_SESSIONS:
        sorted_items = sorted(active_sessions.items(), key=lambda x: x[1].get("created_at", 0))
        to_drop = max(0, len(active_sessions) - MAX_SESSIONS)
        for sid, _ in sorted_items[:to_drop]:
            active_sessions.pop(sid, None)


def _build_llm(temperature: float = 0.2) -> ChatGoogleGenerativeAI:
    return ChatGoogleGenerativeAI(
        model="gemini-2.5-flash",
        temperature=temperature,
        google_api_key=GEMINI_API_KEY
    )


def _extract_json_array(text: str) -> str:
    """
    Sokszor az LLM rak a JSON köré extra magyarázatot.
    Itt kiszedjük az első [ ... ] blokkot és stringként adjuk vissza.
    """
    if not text:
        return "[]"

    t = text.strip()

    if t.startswith("[") and t.endswith("]"):
        return t

    start = t.find("[")
    end = t.rfind("]")
    if start != -1 and end != -1 and end > start:
        return t[start:end + 1].strip()

    return "[]"


def _repair_json_with_llm(bad_json_text: str) -> str:
    """
    Ha az LLM elrontotta a JSON-t, megpróbáljuk vele kijavíttatni.
    (A frontend stringként kapja, szóval nekünk itt csak validálható tömb kell.)
    """
    llm = _build_llm(temperature=0.0)
    prompt = f"""
Csak és kizárólag érvényes JSON tömböt adj vissza, minden más szöveg nélkül.
Javítsd ki az alábbi JSON-t, ha hibás. Ne változtasd meg a mezőneveket.

HIBÁS_JSON:
{bad_json_text}
"""
    fixed = llm.invoke(prompt).content
    return _extract_json_array(fixed)


def _safe_json_array(text: str) -> str:
    """
    1) kiszedi a tömböt
    2) parse-olja
    3) ha hibás: LLM repair
    4) ha még mindig hibás: []
    """
    arr_text = _extract_json_array(text)
    try:
        json.loads(arr_text)
        return arr_text
    except Exception:
        try:
            repaired = _repair_json_with_llm(arr_text)
            json.loads(repaired)
            return repaired
        except Exception:
            return "[]"


def generate_key_concepts(full_text: str) -> str:
    """Generál egy listát a legfontosabb kulcsfogalmakról JSON formátumban."""
    text_limit = 25000

    prompt = f"""
A feladatod:
- Azonosítsd a 10 legfontosabb főfogalmat a jegyzet alapján.
- Minden fogalomhoz adj max. 2 mondatos, magyar definíciót.
- A kimenet SZIGORÚAN egy JSON tömb legyen (semmi markdown, semmi magyarázat).

KIMENET PÉLDA:
[
  {{"fogalom":"Személyes adat","definíció":"..."}},
  {{"fogalom":"Bizalmasság (Confidentiality)","definíció":"..."}}
]

JEGYZET:
{full_text[:text_limit]}
"""
    llm = _build_llm(temperature=0.2)
    raw = llm.invoke(prompt).content
    return _safe_json_array(raw)


def generate_structured_outline(full_text: str) -> str:
    """Generál egy strukturált tartalomjegyzéket a fő szekciókról és fókuszpontokról JSON formátumban."""
    text_limit = 25000

    prompt = f"""
A feladatod:
- Azonosítsd a fő szekciókat a jegyzet alapján.
- Minden szekcióhoz adj 3 fókuszpontot (nehéz/kulcsfontosságú témák).
- A kimenet SZIGORÚAN egy JSON tömb legyen (semmi markdown, semmi magyarázat).

KIMENET PÉLDA:
[
  {{"title":"1. Szekció Címe","focus_points":["Fókuszpont 1","Fókuszpont 2","Fókuszpont 3"]}},
  {{"title":"2. Szekció Címe","focus_points":["...","...","..."]}}
]

JEGYZET:
{full_text[:text_limit]}
"""
    llm = _build_llm(temperature=0.2)
    raw = llm.invoke(prompt).content
    return _safe_json_array(raw)


def slugify_collection_name(filename: str) -> str:
    """
    Tisztítja a fájlnevet a ChromaDB szabályai szerint:
    3-512 karakter, [a-zA-Z0-9._-], ékezetek nélkül.
    """
    base_name = filename.rsplit(".", 1)[0]
    normalized = unicodedata.normalize("NFKD", base_name).encode("ascii", "ignore").decode("ascii")
    clean_name = re.sub(r"[^a-zA-Z0-9._-]", "_", normalized)

    # ha nem betűvel/számmal indulna, levágjuk az elejét
    clean_name = re.sub(r"^[^a-zA-Z0-9]+", "", clean_name)

    if len(clean_name) < 3:
        clean_name = f"col_{clean_name}".strip("_")

    if not clean_name:
        clean_name = "default_collection"

    # ne legyen túl hosszú (biztonság)
    return clean_name[:128]


def looks_like_table_of_contents(text: str) -> bool:
    """
    Domain-agnosztikus heurisztika:
    ha a kontextus inkább tartalomjegyzék/vázlat jellegű (sok rövid sor, sok pontozás/számozás),
    akkor fókuszmódban inkább fallbacket adunk, nem találgatunk.
    """
    t = (text or "").lower()
    lines = [ln.strip() for ln in t.splitlines() if ln.strip()]
    if len(lines) < 8:
        return False

    short_lines = sum(1 for ln in lines if len(ln) <= 40)
    dotted = sum(1 for ln in lines if "...." in ln or "..." in ln)
    numbered = sum(1 for ln in lines if re.match(r"^(\d+(\.\d+)*)\s+", ln) is not None)

    short_ratio = short_lines / max(1, len(lines))
    return (dotted >= 2) or (numbered >= 4 and short_ratio >= 0.6)


# --- Végpontok ---

@app.get("/")
def read_root():
    """Egyszerű tesztvégpont."""
    return {"message": "StudyBuddy Agent Backend fut."}


@app.post("/upload_pdf/")
async def upload_pdf(file: UploadFile = File(...)):
    cleanup_sessions()

    collection_name = slugify_collection_name(file.filename)

    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=".pdf") as tmp:
            temp_file_path = tmp.name
            shutil.copyfileobj(file.file, tmp)

        # 1) Indexelés
        print(f"1. Indexelés indítása: {file.filename} -> Kollekció: {collection_name}")
        vectorstore = index_pdf(pdf_path=temp_file_path, collection_name=collection_name)

        # 2) Teljes, tisztított szöveg kinyerése a generatív funkciókhoz
        print("2. Tisztított teljes szöveg kinyerése a PDF-ből.")
        loader = PyPDFLoader(temp_file_path)
        raw_documents = loader.load()

        cleaned_documents = clean_document_content(raw_documents)
        full_text = "\n\n".join([doc.page_content for doc in cleaned_documents])

        # 3) Tárolás session-ben
        active_sessions[collection_name] = {
            "vectorstore": vectorstore,
            "full_text": full_text,
            "original_filename": file.filename,
            "created_at": _now_ts(),
        }

        print(f"Sikeres feldolgozás: {collection_name}")
        return {
            "status": "success",
            "message": f"'{file.filename}' sikeresen feldolgozva és indexelve.",
            "session_id": collection_name,
        }

    except Exception as e:
        print(f"CRITICAL ERROR a feltöltés során: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Feldolgozási hiba: {str(e)}")

    finally:
        try:
            if "temp_file_path" in locals() and os.path.exists(temp_file_path):
                os.remove(temp_file_path)
        except Exception:
            pass


# 2) Chat Végpont (RAG, Generáció, Fókusz Mód)
@app.post("/chat/", response_model=ChatResponse)
async def chat_with_agent(request: ChatRequest):
    cleanup_sessions()

    session_data = active_sessions.get(request.session_id)
    if not session_data:
        raise HTTPException(status_code=404, detail="Az azonosítóhoz nem tartozik feldolgozott jegyzet...")

    vectorstore = session_data["vectorstore"]
    full_text = session_data["full_text"]

    llm = _build_llm(temperature=0.1)
    user_msg = request.message.lower().strip()

    # --- 1) Agent döntés ---

    # Fókusz mód: célzott magyarázat, de szigorúan jegyzet alapú (nincs találgatás)
    if "fókusz mód" in user_msg:
        print("AGENT DÖNTÉS: FÓKUSZ MÓD aktiválva. Célzott RAG futtatása.")

        retriever = vectorstore.as_retriever(search_kwargs={"k": 12})
        relevant_docs = retriever.get_relevant_documents(request.message)
        context = "\n\n".join([doc.page_content for doc in relevant_docs]).strip()

        # Kontextus-minőség ellenőrzés: ha kevés/TOC jellegű, akkor ne "okoskodjon"
        context_len = len(context)
        low_context = (context_len < 700) or looks_like_table_of_contents(context)

        if low_context:
            response = (
                "Nem tudok konkrét magyarázatot adni a jegyzet alapján, mert a releváns találatok "
                "nem tartalmaznak részletes definíciót / kifejtést (inkább vázlat vagy tartalomjegyzék jellegű).\n\n"
                "Mit tudsz tenni, hogy működjön a fókuszmód:\n"
                "1) Tölts fel olyan PDF-et, amiben a fejezetek szövege is benne van (nem csak a címek).\n"
                "2) Ha van meg a részletes anyag, ugyanígy kérdezz rá fókuszmódban, és akkor a jegyzetből fogok magyarázni.\n"
                "3) Tipp: ha a kérdés szövegét + a válaszlehetőségeket is bemásolod, pontosabb lesz a célzott magyarázat.\n\n"
                "A legközelebbi releváns részlet, amit találtam:\n"
                f"- {context[:350].replace(chr(10), ' ')}..."
            )
            return ChatResponse(response=response, source_documents=[])

        focus_llm = _build_llm(temperature=0.0)

        FOCUS_PROMPT = f"""
Szabály: KIZÁRÓLAG a KONTEXTUS alapján válaszolj. TILOS találgatni.
Ha a kontextus nem elég a konkrét magyarázathoz, írd azt: "Nincs elég információ a jegyzetben."

KONTEXTUS:
{context}

FELADAT:
A felhasználó egy kérdésre rosszul válaszolt. Adj rövid, konkrét javítást az alábbi szerkezetben:

HELYES VÁLASZ:
- (1 sor, ha kiderül a kontextusból; ha nem: "Nincs elég információ a jegyzetben.")

MIÉRT EZ A HELYES:
- 2-4 mondat, konkrétan a kontextus alapján (ne általános okoskodás)

MIT JEGYEZZ MEG:
- 2 bullet point, a kulcs logikáról / megkülönböztető jegyről

KÉRDÉS / ÁLLÍTÁS:
{request.message}
"""
        explanation = focus_llm.invoke(FOCUS_PROMPT).content
        return ChatResponse(response=explanation, source_documents=[])

    # Kulcsfogalmak generálása 
    elif "kulcsfogalmak" in user_msg or "fő fogalmak" in user_msg or "kérem a kulcsfogalmakat" in user_msg:
        print("AGENT DÖNTÉS: Kulcsfogalom Generálás (JSON).")
        return ChatResponse(response=generate_key_concepts(full_text), source_documents=[])

    # Kvíz generálás 
    elif "kvíz" in user_msg or "gyakorló" in user_msg or "kérdés" in user_msg:
        print("AGENT DÖNTÉS: Kvíz Generálás.")

        QUIZ_PROMPT = f"""
A következő jegyzet alapján generálj 5 magyar feleletválasztós kérdést.
Szabályok:
- pontosan 5 elem legyen a tömbben
- a helyes_valasz csak "a" vagy "b" vagy "c" lehet
- kizárólag JSON tömböt adj vissza (semmi más)

KIMENET:
[
  {{"kerdes":"...","valasz_a":"...","valasz_b":"...","valasz_c":"...","helyes_valasz":"a"}}
]

JEGYZET:
{full_text[:25000]}
"""
        raw = llm.invoke(QUIZ_PROMPT).content
        return ChatResponse(response=_safe_json_array(raw), source_documents=[])

    # Összefoglaló generálás
    elif "összefoglal" in user_msg or "rövid leírás" in user_msg or "fő pontok" in user_msg:
        print("AGENT DÖNTÉS: Összefoglaló Generálás.")

        SUMMARY_PROMPT = f"""
Készíts egy magyar, 5-7 mondatos összefoglalót a jegyzet fő témáiról.
Legyen tömör és vizsgára tanulós stílusú.

JEGYZET:
{full_text[:25000]}
"""
        summary = llm.invoke(SUMMARY_PROMPT).content
        return ChatResponse(response=f"Összefoglaló a teljes jegyzetről:\n\n{summary}", source_documents=[])

    # --- 2) Normál RAG lekérdezés (ha nem speciális kérés) ---
    else:
        print("AGENT DÖNTÉS: Normál RAG (Konkrét Lekérdezés).")

        qa_chain = RetrievalQA.from_chain_type(
            llm=llm,
            chain_type="stuff",
            retriever=vectorstore.as_retriever(
        search_type="mmr",
        search_kwargs={"k": 10, "fetch_k": 40, "lambda_mult": 0.7}),
            return_source_documents=True
        )

        result = qa_chain.invoke({"query": request.message})

        sources = []
        for doc in result.get("source_documents", []):
            page_str = str(doc.metadata.get("page", "N/A"))
            sources.append({
                "content": doc.page_content,
                "page": page_str,
                "source": doc.metadata.get("source", "N/A")
            })

        return ChatResponse(
            response=result.get("result", ""),
            source_documents=sources
        )


@app.post("/get_outline/")
async def get_outline(request: ChatRequest):
    """Generál egy strukturált áttekintést (outline) a jegyzetről."""
    cleanup_sessions()

    session_data = active_sessions.get(request.session_id)
    if not session_data:
        raise HTTPException(status_code=404, detail="Ismeretlen munkamenet ID.")

    full_text = session_data["full_text"]

    print("AGENT DÖNTÉS: Útvonaltervező generálása.")
    outline_json = generate_structured_outline(full_text)

    # Frontend-kompatibilis: stringként adjuk vissza a JSON-t
    return {"outline_json": outline_json}
