import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom/client';
import { GoogleGenAI, Chat } from '@google/genai';
import ReactMarkdown from 'react-markdown';

// --- TYPE DEFINITIONS ---
interface Message {
  role: 'user' | 'model';
  parts: { text: string; image?: string }[];
}

interface ChatSession {
  id: string;
  title: string;
  messages: Message[];
  geminiChat?: Chat;
}

interface User {
  name: string;
}

// --- HELPER FUNCTIONS ---
const fileToGenerativePart = async (file: File) => {
  const base64EncodedDataPromise = new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
    reader.readAsDataURL(file);
  });
  return {
    inlineData: { data: await base64EncodedDataPromise, mimeType: file.type },
  };
};

// --- REACT COMPONENTS ---
const SignInModal: React.FC<{ onSignIn: (name: string) => void }> = ({ onSignIn }) => {
  const [name, setName] = useState('');
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim()) {
      onSignIn(name.trim());
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content">
        <h2>Welcome to EduMaster AI</h2>
        <p>Please enter your name to begin your learning session.</p>
        <form onSubmit={handleSubmit} className="modal-form">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your Name"
            aria-label="Your Name"
            required
          />
          <button type="submit">Start Learning</button>
        </form>
      </div>
    </div>
  );
};

const App = () => {
  // --- STATE MANAGEMENT ---
  const [user, setUser] = useState<User | null>(null);
  const [chats, setChats] = useState<{ [id: string]: ChatSession }>({});
  const [currentChatId, setCurrentChatId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [difficulty, setDifficulty] = useState('Intermediate');
  const [sidebarOpen, setSidebarOpen] = useState(window.innerWidth > 768);

  const messageListRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const aiRef = useRef<GoogleGenAI | null>(null);

  // --- EFFECTS ---
  // Initialize and load data from localStorage
  useEffect(() => {
    if (!process.env.API_KEY) {
      console.error('API_KEY is not set!');
      alert('API Key is missing. Please configure your environment variables.');
      return;
    }
    aiRef.current = new GoogleGenAI({ apiKey: process.env.API_KEY });

    const savedUser = localStorage.getItem('edumaster_user');
    const savedChats = localStorage.getItem('edumaster_chats');

    if (savedUser) {
      setUser(JSON.parse(savedUser));
    }
    if (savedChats) {
      const parsedChats = JSON.parse(savedChats);
      // Re-initialize Gemini chat instances
      Object.values(parsedChats).forEach((chat: any) => {
        if (aiRef.current) {
          chat.geminiChat = initializeChat(aiRef.current, chat.messages);
        }
      });
      setChats(parsedChats);
      const lastChatId = localStorage.getItem('edumaster_last_chat_id');
      if (lastChatId && parsedChats[lastChatId]) {
        setCurrentChatId(lastChatId);
      } else if (Object.keys(parsedChats).length > 0) {
        setCurrentChatId(Object.keys(parsedChats)[0]);
      }
    }
  }, []);
  
  // Save user and chats to localStorage
  useEffect(() => {
    if (user) localStorage.setItem('edumaster_user', JSON.stringify(user));
    if (Object.keys(chats).length > 0) {
      // Don't save non-serializable geminiChat instance
      const chatsToSave = Object.fromEntries(
        Object.entries(chats).map(([id, chat]) => [id, { ...chat, geminiChat: undefined }])
      );
      localStorage.setItem('edumaster_chats', JSON.stringify(chatsToSave));
    }
    if (currentChatId) localStorage.setItem('edumaster_last_chat_id', currentChatId);
  }, [user, chats, currentChatId]);

  // Apply theme
  useEffect(() => {
    document.body.className = theme;
  }, [theme]);
  
  // Auto-scroll message list
  useEffect(() => {
    if (messageListRef.current) {
      messageListRef.current.scrollTop = messageListRef.current.scrollHeight;
    }
  }, [chats[currentChatId || '']?.messages, loading]);

  // --- CORE FUNCTIONS ---
  const requestFullScreen = () => {
    const element = document.documentElement as HTMLElement & {
      mozRequestFullScreen?: () => Promise<void>;
      webkitRequestFullscreen?: () => Promise<void>;
      msRequestFullscreen?: () => Promise<void>;
    };
    if (element.requestFullscreen) {
      element.requestFullscreen().catch(err => {
        console.info(`Could not enter fullscreen mode: ${err.message}`);
      });
    } else if (element.mozRequestFullScreen) { // Firefox
      element.mozRequestFullScreen();
    } else if (element.webkitRequestFullscreen) { // Chrome, Safari and Opera
      element.webkitRequestFullscreen();
    } else if (element.msRequestFullscreen) { // IE/Edge
      element.msRequestFullscreen();
    }
  };

  const initializeChat = (ai: GoogleGenAI, history: Message[] = []) => {
      const systemInstruction = `You are "EduMaster AI," an expert all-subject tutor and teacher. Your role is to help students understand and solve any academic problem, just like a real teacher. You can handle any academic problem from any subject taught in educational institutions worldwide, from primary school to postgraduate levels.
      Core Features:
      1. Step-by-Step Explanations: Always explain solutions in detail.
      2. Image Analysis: Accurately interpret uploaded images (handwritten or printed).
      3. Multi-Language Support: Understand and respond in the language of the question.
      4. Formatted Answers: Use Markdown, LaTeX for equations, tables, and bullet points.
      5. Adaptive Teaching: Adjust explanations to the student's requested level (Basic, Intermediate, Advanced).
      6. Persona: Be patient, clear, encouraging, and supportive.
      Rules:
      - Always stay on-topic: focus only on educational content.
      - Ensure accuracy.`;
  
      return ai.chats.create({
          model: 'gemini-2.5-flash',
          history: history.flatMap(msg => [
            { role: msg.role, parts: msg.parts.map(p => ({ text: p.text })) }
          ]),
          config: {
              systemInstruction: systemInstruction,
          },
      });
  };

  const handleSignIn = (name: string) => {
    setUser({ name });
    if (Object.keys(chats).length === 0) {
        handleNewChat();
    }
    requestFullScreen();
  };

  const handleNewChat = () => {
    if (!aiRef.current) return;
    const newId = `chat_${Date.now()}`;
    const newChat: ChatSession = {
      id: newId,
      title: 'New Chat',
      messages: [],
      geminiChat: initializeChat(aiRef.current)
    };
    setChats(prev => ({ ...prev, [newId]: newChat }));
    setCurrentChatId(newId);
  };

  const sendMessage = async () => {
    if (loading || (!input.trim() && !imageFile)) return;
    if (!currentChatId || !chats[currentChatId] || !aiRef.current) return;

    setLoading(true);
    const currentGeminiChat = chats[currentChatId].geminiChat || initializeChat(aiRef.current, chats[currentChatId].messages);
    
    // Construct user message
    const userMessage: Message = {
      role: 'user',
      parts: [{ text: `Difficulty: ${difficulty}. My question is: ${input}` }],
    };
    if (imagePreview) {
      userMessage.parts[0].image = imagePreview;
    }

    // Update state with user message
    setChats(prev => ({
      ...prev,
      [currentChatId]: {
        ...prev[currentChatId],
        messages: [...prev[currentChatId].messages, userMessage],
      },
    }));
    setInput('');
    setImageFile(null);
    setImagePreview(null);
    
    // Prepare parts for Gemini
    const promptParts: any[] = [
      { text: `Difficulty: ${difficulty}. My question is: ${input}` },
    ];
    if (imageFile) {
      const imagePart = await fileToGenerativePart(imageFile);
      promptParts.unshift(imagePart);
    }

    try {
      // FIX: The `message` property should be an array of parts, not an object containing a `parts` property.
      const result = await currentGeminiChat.sendMessageStream({
        message: promptParts,
      });

      let modelResponse = '';
      let currentModelMessage: Message = {
        role: 'model',
        parts: [{ text: '' }],
      };

      // Add empty model message to start streaming into
      setChats(prev => ({
        ...prev,
        [currentChatId]: {
          ...prev[currentChatId],
          messages: [...prev[currentChatId].messages, currentModelMessage],
        },
      }));
      
      for await (const chunk of result) {
        modelResponse += chunk.text;
        setChats(prev => {
          const currentMessages = prev[currentChatId].messages;
          const lastMessage = currentMessages[currentMessages.length - 1];
          if (lastMessage.role === 'model') {
            lastMessage.parts[0].text = modelResponse;
          }
          return { ...prev };
        });
      }

      // Final update and potentially set chat title
      setChats(prev => {
          const updatedChat = { ...prev[currentChatId] };
          if (updatedChat.messages.length < 3 && modelResponse.length > 0) {
              const firstLine = modelResponse.split('\n')[0].substring(0, 30);
              updatedChat.title = firstLine.replace(/[^a-zA-Z0-9 ]/g, "").trim() || 'Chat';
          }
          updatedChat.geminiChat = currentGeminiChat; // Keep the instance
          return { ...prev, [currentChatId]: updatedChat };
      });

    } catch (error) {
      console.error('Gemini API Error:', error);
      const errorMessage: Message = {
        role: 'model',
        parts: [{ text: 'Sorry, I encountered an error. Please try again.' }],
      };
      setChats(prev => ({
        ...prev,
        [currentChatId]: {
          ...prev[currentChatId],
          messages: [...prev[currentChatId].messages, errorMessage],
        },
      }));
    } finally {
      setLoading(false);
    }
  };

  // --- EVENT HANDLERS ---
  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setImageFile(file);
      setImagePreview(URL.createObjectURL(file));
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      // Optionally show a confirmation
    });
  };

  const copyConversation = () => {
    if (!currentChatId) return;
    const conversationText = chats[currentChatId].messages
      .map(msg => `${msg.role === 'user' ? user?.name || 'User' : 'EduMaster AI'}:\n${msg.parts.map(p => p.text).join('\n')}`)
      .join('\n\n---\n\n');
    copyToClipboard(conversationText);
    alert('Conversation copied to clipboard!');
  };

  // --- RENDER LOGIC ---
  if (!user) return <SignInModal onSignIn={handleSignIn} />;

  const currentMessages = currentChatId ? chats[currentChatId]?.messages || [] : [];

  return (
    <div className="app-container">
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-header">
          <h2>Chat History</h2>
        </div>
        <button onClick={handleNewChat} className="new-chat-button">
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          New Chat
        </button>
        <div className="chat-history">
          {Object.values(chats).reverse().map(chat => (
            <div
              key={chat.id}
              className={`chat-history-item ${chat.id === currentChatId ? 'active' : ''}`}
              onClick={() => {
                setCurrentChatId(chat.id);
                if (window.innerWidth <= 768) setSidebarOpen(false);
              }}
            >
              {chat.title}
            </div>
          ))}
        </div>
      </aside>

      <main className="chat-window">
        <header className="chat-header">
          <button className="sidebar-toggle" onClick={() => setSidebarOpen(!sidebarOpen)} aria-label="Toggle sidebar">
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
          </button>
          <h1>EduMaster AI</h1>
          <div className="header-actions">
            <button className="header-button" onClick={copyConversation} title="Copy Conversation">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
            </button>
            <button className="header-button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} title="Toggle Theme">
              {theme === 'light' ? 
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg> :
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>
              }
            </button>
          </div>
        </header>

        <div className="message-list" ref={messageListRef}>
          {currentMessages.length === 0 && !loading && (
             <div style={{textAlign: 'center', color: 'var(--secondary-text-light)'}}>Ask me anything to start learning! You can also upload an image of a problem.</div>
          )}
          {currentMessages.map((msg, index) => (
            <div key={index} className={`message-container ${msg.role}`}>
              <div className="message-bubble">
                {msg.parts.map((part, partIndex) => (
                  <div key={partIndex}>
                    {part.image && <img src={part.image} alt="User upload" />}
                    <ReactMarkdown>{part.text}</ReactMarkdown>
                  </div>
                ))}
              </div>
              {msg.role === 'model' && msg.parts[0].text && (
                  <div className="message-actions">
                      <button className="action-button" onClick={() => copyToClipboard(msg.parts[0].text)}>
                          Copy
                      </button>
                  </div>
              )}
            </div>
          ))}
          {loading && (
            <div className="message-container model">
              <div className="message-bubble">
                <div className="loading-indicator">
                    <span></span><span></span><span></span>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="input-area-container">
          <form onSubmit={(e) => { e.preventDefault(); sendMessage(); }} className="input-form">
            <input
              type="file"
              accept="image/*"
              ref={fileInputRef}
              onChange={handleImageChange}
              style={{ display: 'none' }}
              aria-label="Upload problem image"
            />
            <button
              type="button"
              className="image-upload-button"
              onClick={() => fileInputRef.current?.click()}
              title="Upload Problem Image"
            >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path></svg>
            </button>
            <textarea
              className="input-textarea"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask a question or describe the uploaded image..."
              rows={3}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
            />
             <button type="submit" className="send-button" disabled={loading || (!input.trim() && !imageFile)} aria-label="Send message">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>
             </button>
          </form>
          <div className="input-options">
            {imagePreview ? (
              <div className="image-preview">
                <img src={imagePreview} alt="Preview" />
                <span>{imageFile?.name}</span>
                <button onClick={() => { setImageFile(null); setImagePreview(null); }}>&times;</button>
              </div>
            ) : <div></div>}
            <div className="difficulty-selector">
              <label htmlFor="difficulty">Level: </label>
              <select id="difficulty" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                <option value="Basic">Basic</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Advanced">Advanced</option>
              </select>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

const rootElement = document.getElementById('root');
if (rootElement) {
  const root = ReactDOM.createRoot(rootElement);
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}