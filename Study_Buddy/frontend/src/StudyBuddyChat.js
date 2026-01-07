import React, { useState, useCallback, useMemo } from 'react';
import axios from 'axios';

// A FastAPI Backend URL-je, ahová a kéréseket küldjük
const API_BASE_URL = 'http://localhost:8000';

// --- Kvíz Eredmény Áttekintő Komponens ---
function QuizDisplay({ questions, answers, score, onQuizClose, onReviewRequest }) {
  const [reviewQuestionIndex, setReviewQuestionIndex] = useState(null);
  const [focusExplanation, setFocusExplanation] = useState('');
  const [isFocusLoading, setIsFocusLoading] = useState(false);
  
  const answerKeys = ['a', 'b', 'c'];

  const getAnswerText = (question, key) => {
    const keyMap = { 'a': 'valasz_a', 'b': 'valasz_b', 'c': 'valasz_c' };
    return question[keyMap[key]];
  };

  const handleReviewRequest = async (index, questionText) => {
    if (isFocusLoading) return;
    setIsFocusLoading(true);
    setFocusExplanation('Keresem a magyarázatot a jegyzetben...');
    
    const explanation = await onReviewRequest(questionText);
    
    setFocusExplanation(explanation);
    setIsFocusLoading(false);
  };
  
  const handleSetReviewQuestion = (index) => {
      setReviewQuestionIndex(index);
      setFocusExplanation('');
      setIsFocusLoading(false);
  }
  
  const currentQuestion = reviewQuestionIndex !== null ? questions[reviewQuestionIndex] : null;

  if (reviewQuestionIndex !== null) {
      // --- Kérdés Áttekintő Nézet ---
      return (
          <div style={styles.quizReviewDetail}>
              <h4 style={styles.questionText}>Áttekintés: {reviewQuestionIndex + 1}. Kérdés</h4>
              <p style={{color: styles.quizReviewDetail.color}}>{currentQuestion.kerdes}</p>
              
              <div style={styles.reviewOptions}>
                  {answerKeys.map(key => {
                      const selected = answers[reviewQuestionIndex] === key;
                      const correct = currentQuestion.helyes_valasz === key;
                      
                      let backgroundColor = styles.quizReviewDetail.backgroundColor; 
                      if (correct) backgroundColor = '#28a745'; 
                      if (selected && !correct) backgroundColor = '#dc3545';

                      return (
                          <div 
                              key={key} 
                              style={{...styles.quizButton, backgroundColor, color: 'white', borderColor: '#444'}}
                          >
                              {key.toUpperCase()}. {getAnswerText(currentQuestion, key)}
                              {correct && <strong> (Helyes Válasz)</strong>}
                              {selected && !correct && <strong> (Az Ön Rossz Válasza)</strong>}
                          </div>
                      );
                  })}
              </div>

              {/* Fókusz Mód Visszacsatolás */}
              <div style={styles.focusModeBox}>
                <button 
                    onClick={() => handleReviewRequest(reviewQuestionIndex, currentQuestion.kerdes)} 
                    disabled={isFocusLoading}
                    style={{...styles.button, backgroundColor: '#ffc107', marginRight: '10px'}}
                >
                    {isFocusLoading ? 'Fókusz Mód keresés...' : '🔎 Fókusz Mód: Kérj Magyarázatot!'}
                </button>
                {focusExplanation && <p style={{marginTop: '10px', whiteSpace: 'pre-wrap', color: styles.quizReviewDetail.color}}>{focusExplanation}</p>}
              </div>

              <button onClick={() => handleSetReviewQuestion(null)} style={{...styles.button, backgroundColor: '#6c757d', marginTop: '20px'}}>
                  Vissza az Eredményekhez
              </button>
          </div>
      );
  }

  // --- Eredmény Összefoglaló Nézet ---
  return (
    <div style={styles.quizResults}>
      <h3>Kvíz Eredmények</h3>
      <p style={{color: styles.quizResults.color}}>A pontszámod: <strong>{score} / {questions.length}</strong></p>
      
      <div style={styles.reviewList}>
          {questions.map((q, index) => {
              const isCorrect = answers[index] === q.helyes_valasz;
              return (
                  <button 
                      key={index} 
                      onClick={() => handleSetReviewQuestion(index)}
                      style={{ 
                          ...styles.reviewButton,
                          backgroundColor: isCorrect ? '#004d00' : '#4d0000',
                          color: 'white',
                          borderColor: isCorrect ? '#333' : '#333',
                      }}
                  >
                      <strong>{index + 1}. kérdés:</strong> {isCorrect ? '✅ Helyes' : '❌ Helytelen'} (Kattints az áttekintéshez)
                  </button>
              );
          })}
      </div>
      
      <button onClick={onQuizClose} style={{...styles.button, backgroundColor: '#dc3545', marginTop: '15px'}}>
          Kvíz Bezárása
      </button>
    </div>
  );
}

// --- Kvíz Kitöltő Komponens (Stílusok adaptálva) ---
function QuizTaking({ questions, onQuizComplete }) {
    const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
    const [answers, setAnswers] = useState({});
  
    const handleAnswer = (questionIndex, selectedAnswerKey) => {
        setAnswers({ ...answers, [questionIndex]: selectedAnswerKey });
    };

    const handleNext = () => {
        if (currentQuestionIndex < questions.length - 1) {
            setCurrentQuestionIndex(currentQuestionIndex + 1);
        } else {
            let correctCount = 0;
            questions.forEach((q, index) => {
                if (answers[index] === q.helyes_valasz) {
                    correctCount++;
                }
            });
            onQuizComplete(answers, correctCount);
        }
    };

    const currentQuestion = questions[currentQuestionIndex];

    return (
        <div style={styles.quizContainer}>
            <h4 style={{color: styles.quizContainer.color}}>{currentQuestionIndex + 1}. kérdés a {questions.length}-ből</h4>
            <p style={{...styles.questionText, color: styles.quizContainer.color}}>{currentQuestion.kerdes}</p>
            
            {['valasz_a', 'valasz_b', 'valasz_c'].map((key) => (
              <button
                key={key}
                onClick={() => handleAnswer(currentQuestionIndex, key.split('_')[1])}
                disabled={answers[currentQuestionIndex]}
                style={{
                  ...styles.quizButton,
                  backgroundColor: answers[currentQuestionIndex] === key.split('_')[1] ? '#444' : styles.quizButton.backgroundColor,
                  color: 'white',
                  borderColor: '#555',
                }}
              >
                {key.split('_')[1].toUpperCase()}. {currentQuestion[key]}
              </button>
            ))}

            <button 
              onClick={handleNext} 
              disabled={!answers[currentQuestionIndex]}
              style={{...styles.button, float: 'right', marginTop: '15px'}}
            >
              {currentQuestionIndex < questions.length - 1 ? 'Következő Kérdés' : 'Eredmények Megtekintése'}
            </button>
        </div>
    );
}

// --- Kulcsfogalom Kártya Komponens ---
function ConceptCardDisplay({ concepts }) {
    return (
        <div style={styles.conceptContainer}>
            <h4 style={{textAlign: 'center', marginBottom: '15px', color: '#80bdff'}}>Fő Kulcsfogalmak</h4>
            <div style={styles.conceptGrid}>
                {concepts.map((concept, index) => (
                    <div key={index} style={styles.conceptCard}>
                        <h5 style={styles.conceptTitle}>{concept.fogalom}</h5>
                        <p style={styles.conceptDefinition}>{concept.definíció}</p>
                    </div>
                ))}
            </div>
        </div>
    );
}

// --- Útvonaltervező Vázlat Komponens ---
function OutlineDisplay({ outline, handleFocusPointClick, onClose }) {
    return (
        <div style={styles.outlineContainer}>
            <h4 style={{textAlign: 'center', color: '#ffc107', marginBottom: '15px'}}>Jegyzet Strukturált Vázlata</h4>
            
            {outline.map((section, index) => (
                <div key={index} style={styles.sectionCard}>
                    <h5 style={styles.sectionTitle}>{section.title}</h5>
                    <ul style={styles.focusList}>
                        {section.focus_points.map((point, pIndex) => (
                            <li key={pIndex}>
                                <button 
                                    onClick={() => handleFocusPointClick(point)}
                                    style={styles.focusButton}
                                    title={`Kattints a "${point}" RAG lekérdezéséhez`}
                                >
                                    ➡️ {point}
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
            ))}
            
            <button onClick={onClose} style={{...styles.button, backgroundColor: '#dc3545', marginTop: '20px', width: '100%'}}>
                Vázlat Elrejtése
            </button>
        </div>
    );
}


// --- Fő Chat Komponens ---
function StudyBuddyChat() {
  const [sessionID, setSessionID] = useState(null);
  const [file, setFile] = useState(null);
  const [messages, setMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  
  // Kvíz, Kulcsfogalom, Vázlat Állapotok
  const [quizQuestions, setQuizQuestions] = useState(null);
  const [quizAnswers, setQuizAnswers] = useState(null);
  const [quizScore, setQuizScore] = useState(0);
  const [keyConcepts, setKeyConcepts] = useState(null); 
  const [cachedKeyConcepts, setCachedKeyConcepts] = useState(null); 
  const [outline, setOutline] = useState(null);
  const [cachedOutline, setCachedOutline] = useState(null);

  const isFileProcessing = useMemo(() => isLoading && !sessionID, [isLoading, sessionID]);

  const parseJSON = (text) => {
      try {
          const jsonMatch = text.match(/\[\s*{[^]*}\s*\]/m); 
          if (jsonMatch) {
              const jsonString = jsonMatch[0].replace(/\n/g, '').trim();
              return JSON.parse(jsonString);
          }
          return JSON.parse(text);
      } catch (e) {
          return null;
      }
  };

  // --- PDF Feltöltés Logikája ---
  const handleFileUpload = async () => {
    if (!file) {
      alert('Kérem, válasszon egy PDF fájlt a feltöltéshez!');
      return;
    }

    // Reset az előző session-höz
    setSessionID(null);
    setQuizQuestions(null);
    setQuizAnswers(null);
    
    setKeyConcepts(null); 
    setCachedKeyConcepts(null); 
    setOutline(null);
    setCachedOutline(null); 
    
    setMessages([{ sender: 'System', text: `Feldolgozás alatt: ${file.name}...` }]);
    setIsLoading(true);

    const formData = new FormData();
    formData.append('file', file);

    try {
      const response = await axios.post(`${API_BASE_URL}/upload_pdf/`, formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });

      const { session_id, message } = response.data;
      setSessionID(session_id);
      
      let newMessages = [{ sender: 'Agent', text: `${message} A jegyzet aktív. Használja a gyors gombokat vagy kérdezzen!` }];

      setMessages(prev => [...prev, ...newMessages]); 

    } catch (error) {
      console.error('Fájlfeldolgozási hiba:', error);
      setMessages(prev => [...prev, { sender: 'System', text: `HIBA: Nem sikerült feldolgozni a fájlt. ${error.response?.data?.detail || error.message}` }]);
    } finally {
      setIsLoading(false);
    }
  };
  
  // Kvíz Logika
  const handleQuizClose = () => {
      setQuizQuestions(null);
      setQuizAnswers(null);
      setQuizScore(0);
      setMessages(prev => [...prev, { sender: 'System', text: 'Kvíz sikeresen lezárva. Folytathatja a tanulást.' }]);
  }

  const handleQuizComplete = (answers, score) => {
    setQuizAnswers(answers);
    setQuizScore(score);
  };

  // --- Fókusz Mód Kérés a Backendnek ---
  const handleReviewRequest = useCallback(async (questionText) => {
    try {
        const requestData = {
            session_id: sessionID,
            message: `FÓKUSZ MÓD: Kérem, magyarázza el tömören a jegyzet alapján, miért ez a helyes válasz a következő kérdésre: "${questionText}"`,
        };
        
        const response = await axios.post(`${API_BASE_URL}/chat/`, requestData); 
        
        return response.data.response;

    } catch (error) {
        console.error('Fókusz Mód hiba:', error);
        return `Hiba történt a magyarázat kérése során: ${error.message}`;
    }
  }, [sessionID]);

  // --- ÚTVONALTERVEZŐ: Memória alapú Cache kezelése ---
  const handleGetOutline = useCallback(async () => {
    if (!sessionID || isLoading) return;

    // CACHING CHECK
    if (cachedOutline) {
        setOutline(cachedOutline); 
        setMessages(prev => [...prev, { sender: 'Agent', text: 'Strukturált áttekintő előzőleg generálva (memória). Görgessen a megtekintéshez.' }]);
        return;
    }

    setIsLoading(true);
    setOutline(null);
    setMessages(prev => [...prev, { sender: 'User', text: 'Kérem a jegyzet strukturált áttekintését...' }]);

    try {
        const requestData = { session_id: sessionID, message: "Kérem az áttekintést" };

        const response = await axios.post(`${API_BASE_URL}/get_outline/`, requestData);
        
        const outlineJsonText = response.data.outline_json;
        const parsedOutline = parseJSON(outlineJsonText);

        if (parsedOutline && parsedOutline.length > 0) {
            setCachedOutline(parsedOutline); // Mentés a gyorsítótárba
            setOutline(parsedOutline); // Megjelenítés
            setMessages(prev => [...prev, { sender: 'Agent', text: 'Strukturált áttekintő generálva! Görgessen a megtekintéshez.' }]);
        } else {
            setMessages(prev => [...prev, { sender: 'Agent', text: `Hiba: Nem sikerült a vázlat JSON-t feldolgozni. Kimenet:\n${outlineJsonText}` }]);
        }

    } catch (error) {
        console.error('Outline hiba:', error);
        setMessages(prev => [...prev, { sender: 'System', text: `HIBA: Nem sikerült az áttekintést lekérni. ${error.message}` }]);
    } finally {
        setIsLoading(false);
    }
  }, [sessionID, isLoading, cachedOutline]);

  // --- 2. Chat Küldés Logikája (Kulcsfogalmak és Kvíz Kezelése) ---
  const handleSendMessage = useCallback(async (messageOverride = null) => {
    const userMessage = (messageOverride || inputMessage).trim();
    
    if (!userMessage || !sessionID || isLoading) return;

    // Reset a competing views
    setOutline(null); 
    setKeyConcepts(null); 
    
    setMessages(prev => [...prev, { sender: 'User', text: userMessage }]);
    setInputMessage('');
    setIsLoading(true);

    try {
      const requestData = {
        session_id: sessionID,
        message: userMessage,
      };

      const response = await axios.post(`${API_BASE_URL}/chat/`, requestData);
      
      const agentResponse = response.data.response;
      
      // *** 1. Kvíz Detektálás ***
      if (userMessage.toLowerCase().includes('kvíz') || userMessage.toLowerCase().includes('gyakorló')) {
          const quizQuestionsParsed = parseJSON(agentResponse);
          if (quizQuestionsParsed && quizQuestionsParsed.length > 0) {
              setMessages(prev => [...prev, { sender: 'Agent', text: 'Kvíz generálva! Indítom az interaktív tesztet.' }]);
              setQuizQuestions(quizQuestionsParsed);
              setQuizAnswers(null);
              return; 
          } else {
              setMessages(prev => [...prev, { sender: 'Agent', text: `Nem sikerült érvényes kvíz JSON-t generálni. Próbálja újra, vagy pontosítson! A kimenet:\n${agentResponse}` }]);
              setIsLoading(false);
              return;
          }
      } 
      
      // *** 2. Kulcsfogalom Detektálás ***
      if (userMessage.toLowerCase().includes('kulcsfogalmak') || userMessage.toLowerCase().includes('fő fogalmak')) {
          
          // CACHING CHECK
          if (cachedKeyConcepts) {
              setKeyConcepts(cachedKeyConcepts); // Megjelenítés a cache-ből
              setMessages(prev => [...prev, { sender: 'Agent', text: 'A kulcsfogalmak már generálva lettek, memória (cache) alapján megjelenítve.' }]);
              setIsLoading(false);
              return;
          }

          const concepts = parseJSON(agentResponse);
          if (concepts && concepts.length > 0) {
              setCachedKeyConcepts(concepts); // Mentés a gyorsítótárba
              setKeyConcepts(concepts); // Megjelenítés
              setMessages(prev => [...prev, { sender: 'Agent', text: 'Kulcsfogalmak generálva! Görgessen a kártyák megtekintéséhez.' }]);
              return;
          } else {
              setMessages(prev => [...prev, { sender: 'Agent', text: 'Nem sikerült érvényes fogalom JSON-t generálni. Lehet, hogy a jegyzet túl rövid, vagy az LLM hibázott.' }]);
              setIsLoading(false);
              return;
          }
      }

      // *** 3. Normál RAG/Összefoglaló Válasz ***
      
      // Normál RAG-nál reseteljük a kártya/vázlat megjelenítő állapotokat
      setKeyConcepts(null); 

      setMessages(prev => [...prev, { sender: 'Agent', text: agentResponse }]);

    } catch (error) {
      console.error('Chat hiba:', error);
      setMessages(prev => [...prev, { sender: 'System', text: `HIBA: Nem sikerült válaszolni. ${error.response?.data?.detail || error.message}` }]);
    } finally {
      setIsLoading(false);
    }
  }, [inputMessage, sessionID, isLoading, cachedKeyConcepts]);


  // --- 3. UI Vizuális Elrendezés ---
  return (
    <div style={{...styles.fullAppContainer}}> {/* Fő konténer stílus */}
      <div style={styles.container}>
        <h1 style={styles.header}>MemoMágus📚</h1>

        {/* Fájlfeltöltés szakasz */}
        <div style={styles.uploadContainer}>
          <input 
            type="file" 
            accept=".pdf" 
            onChange={(e) => setFile(e.target.files[0])} 
            disabled={isFileProcessing}
          />
          <button 
            onClick={handleFileUpload} 
            disabled={!file || isFileProcessing}
            style={styles.button}
          >
            {sessionID ? 'Új Jegyzet Feltöltése' : 'Feltöltés és Indexelés'}
          </button>
          {sessionID && <p style={styles.info}>Jegyzet aktív: {sessionID} | Új fájl feltöltése felülírja a régit.</p>}
        </div>
        
        {/* Gyors Gombok */}
        {sessionID && !quizQuestions && (
          <div style={styles.quickActions}>
              <button 
                  onClick={() => handleSendMessage("Készíts egy rövid összefoglalót")}
                  disabled={isLoading}
                  style={styles.quickButton}
              >
                  Készíts egy rövid összefoglalót 📖
              </button>
              <button 
                  onClick={() => handleSendMessage("Szeretnék kvízt")}
                  disabled={isLoading}
                  style={styles.quickButton}
              >
                  Szeretnék kvízt ❓
              </button>
              <button 
                  onClick={() => handleSendMessage("Kérem a kulcsfogalmakat")}
                  disabled={isLoading}
                  style={{...styles.quickButton, backgroundColor: '#00bcd4'}}
              >
                  Kérd a Kulcsfogalmakat 🏷️
              </button>
              <button 
                  onClick={handleGetOutline}
                  disabled={isLoading}
                  style={{...styles.quickButton, backgroundColor: '#ff9800'}}
              >
                  Útvonaltervező Vázlat 🗺️
              </button>
          </div>
        )}


        {/* Chat előzmény / Kvíz Ablak */}
        <div style={styles.chatWindow}>
          {quizQuestions && !quizAnswers ? (
              // 1. Kvíz kitöltése
              <QuizTaking 
                  questions={quizQuestions} 
                  onQuizComplete={handleQuizComplete} 
              />
          ) : quizQuestions && quizAnswers ? (
              // 2. Kvíz Eredmények és Áttekintés
               <QuizDisplay 
                  questions={quizQuestions} 
                  answers={quizAnswers} 
                  score={quizScore}
                  onQuizClose={handleQuizClose}
                  onReviewRequest={handleReviewRequest}
               />
          ) : (
               <>
                  {/* 3a. Útvonaltervező Vázlat Megjelenítése */}
                  {outline && (
                      <div style={{marginBottom: '20px'}}>
                          <OutlineDisplay 
                              outline={outline} 
                              handleFocusPointClick={(point) => { 
                                  setOutline(null); 
                                  handleSendMessage(point); 
                              }}
                              onClose={() => setOutline(null)}
                          />
                           <div style={{clear: 'both', marginBottom: '10px'}} />
                      </div>
                  )}
                  
                  {/* 3b. Kulcsfogalom Kártyák Megjelenítése */}
                  {keyConcepts && (
                      <div style={{marginBottom: '20px'}}>
                          <ConceptCardDisplay concepts={keyConcepts} />
                          <button onClick={() => setKeyConcepts(null)} style={{...styles.button, backgroundColor: '#6c757d', marginTop: '10px', float: 'right'}}>
                              Kártyák Elrejtése
                          </button>
                          <div style={{clear: 'both', marginBottom: '10px'}} />
                      </div>
                  )}
                  
                  {/* 3c. Chat előzmény */}
                  {messages.map((msg, index) => (
                      <div key={index} style={msg.sender === 'User' ? styles.userMessage : styles.agentMessage}>
                          <strong>{msg.sender}:</strong> <span style={{whiteSpace: 'pre-wrap'}}>{msg.text}</span>
                      </div>
                  ))}
              </>
          )}
          {isLoading && !quizQuestions && <div style={styles.agentMessage}><strong>Agent:</strong> Gépelés...</div>}
        </div>

        {/* Bemeneti mező */}
        <div style={styles.inputContainer}>
          <input
            type="text"
            value={inputMessage}
            onChange={(e) => setInputMessage(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
            placeholder={sessionID ? 'Kérdezzen a jegyzetről...' : 'Először töltse fel a PDF-et!'}
            disabled={!sessionID || isLoading || !!quizQuestions || !!outline}
            style={styles.inputField}
          />
          <button onClick={() => handleSendMessage()} disabled={!sessionID || isLoading || !inputMessage.trim() || !!quizQuestions || !!outline} style={styles.button}>
            Küldés
          </button>
        </div>
      </div>
    </div>
  );
}

// Egyszerű beágyazott stílusok
const styles = {
    fullAppContainer: {
        backgroundColor: '#1e1e1e',
        minHeight: '100vh',
        padding: '20px 0',
    },
    container: {
        maxWidth: '800px',
        margin: '50px auto',
        padding: '20px',
        border: '1px solid #444',
        borderRadius: '8px',
        fontFamily: 'Arial, sans-serif',
        backgroundColor: '#252526',
        color: '#fff', 
    },
    header: {
        textAlign: 'center',
        color: '#fff', 
    },
    uploadContainer: {
        marginBottom: '20px',
        paddingBottom: '15px',
        borderBottom: '1px solid #444',
        display: 'flex', 
        gap: '10px',
        alignItems: 'center'
    },
    info: {
        marginTop: '10px',
        color: '#28a745',
        fontSize: '0.9em'
    },
    chatWindow: {
        height: '400px',
        border: '1px solid #444',
        padding: '10px',
        overflowY: 'auto', 
        marginBottom: '20px',
        backgroundColor: '#333',
        position: 'relative',
    },
    userMessage: {
        margin: '5px 0',
        textAlign: 'right',
        color: '#80bdff',
    },
    agentMessage: {
        margin: '5px 0',
        textAlign: 'left',
        color: '#fff',
    },
    inputContainer: {
        display: 'flex',
    },
    inputField: {
        flexGrow: 1,
        padding: '10px',
        marginRight: '10px',
        borderRadius: '4px',
        border: '1px solid #444',
        backgroundColor: '#333',
        color: '#fff', 
    },
    button: {
        padding: '10px 15px',
        backgroundColor: '#007bff',
        color: 'white',
        border: 'none',
        borderRadius: '4px',
        cursor: 'pointer',
    },
    // Kvíz Stílusok
    quizContainer: {
        padding: '10px',
        backgroundColor: '#333',
        borderRadius: '8px',
        color: '#fff',
    },
    quizButton: {
        display: 'block',
        width: '100%',
        padding: '10px',
        margin: '8px 0',
        textAlign: 'left',
        border: '1px solid #555',
        borderRadius: '4px',
        cursor: 'pointer',
        transition: 'background-color 0.2s',
        boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
        backgroundColor: '#2d2d2d',
        color: '#fff',
    },
    questionText: {
        fontWeight: 'bold',
        fontSize: '1.1em',
        marginBottom: '15px',
        color: '#fff',
    },
    quickActions: {
        marginBottom: '15px',
        display: 'flex',
        gap: '10px',
        flexWrap: 'wrap'
    },
    quickButton: {
        padding: '8px 12px',
        backgroundColor: '#28a745',
        color: 'white',
        border: 'none',
        borderRadius: '4px',
        cursor: 'pointer',
        fontSize: '0.9em',
        flexGrow: 1,
    },
    quizResults: {
        padding: '20px',
        textAlign: 'center',
        backgroundColor: '#333',
        borderRadius: '8px',
        color: '#fff',
    },
    reviewList: {
        textAlign: 'left',
        margin: '20px 0',
        padding: '0 10%',
        display: 'flex',
        flexDirection: 'column',
        gap: '5px'
    },
    reviewButton: {
        width: '100%',
        padding: '10px',
        margin: '5px 0',
        borderRadius: '4px',
        borderWidth: '1px',
        cursor: 'pointer',
        textAlign: 'left',
        backgroundColor: '#2d2d2d',
        color: '#fff',
    },
    quizReviewDetail: {
        padding: '10px',
        backgroundColor: '#333',
        borderRadius: '8px',
        textAlign: 'left',
        color: '#fff',
    },
    reviewOptions: {
        marginTop: '20px',
    },
    focusModeBox: {
        border: '1px solid #ffc107',
        padding: '15px',
        borderRadius: '4px',
        backgroundColor: '#404040',
        marginTop: '20px',
        color: '#fff',
    },
    // Kártya stílusok
    conceptContainer: {
        border: '1px solid #444',
        padding: '15px',
        borderRadius: '8px',
        backgroundColor: '#333',
    },
    conceptGrid: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', 
        gap: '15px',
    },
    conceptCard: {
        padding: '15px',
        backgroundColor: '#2d2d2d',
        borderRadius: '8px',
        borderLeft: '4px solid #80bdff',
        boxShadow: '0 2px 4px rgba(0, 0, 0, 0.3)',
        transition: 'transform 0.2s',
    },
    conceptTitle: {
        fontSize: '1.1em',
        fontWeight: 'bold',
        color: '#80bdff',
        marginBottom: '5px',
    },
    conceptDefinition: {
        fontSize: '0.9em',
        color: '#ccc',
    },
    // Útvonaltervező Stílusok
    outlineContainer: {
        padding: '15px',
        border: '1px solid #ff9800', 
        borderRadius: '8px',
        backgroundColor: '#383838',
    },
    sectionCard: {
        borderBottom: '1px solid #444',
        marginBottom: '10px',
        paddingBottom: '10px',
    },
    sectionTitle: {
        fontSize: '1.2em',
        color: '#ffc107',
        marginBottom: '5px',
        fontWeight: 'bold',
    },
    focusList: {
        listStyleType: 'none',
        paddingLeft: '0',
    },
    focusButton: {
        border: 'none',
        backgroundColor: 'transparent',
        textAlign: 'left',
        cursor: 'pointer',
        color: '#80bdff',
        textDecoration: 'underline',
        padding: '5px 0',
        fontSize: '0.9em',
        width: '100%',
    }
};


export default StudyBuddyChat;