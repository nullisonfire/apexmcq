import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc, collection, doc, onSnapshot, orderBy, query, serverTimestamp,
  setDoc, updateDoc, where,
} from 'firebase/firestore';
import { auth } from '../lib/firebase';
import { ArrowLeft, FileText, Headphones, MessageCircle, Mic, Paperclip, Send, Square, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { usePlatform } from '../context/PlatformContext';
import { StudentShell } from '../components/AppShells';

type SupportConversation = {
  id: string; ownerId: string; ownerName: string; ownerEmail: string;
  status: 'open' | 'closed'; lastMessage?: string; lastMessageAt?: unknown;
};
type SupportAttachment = { name: string; contentType: string; size: number; url: string; kind: 'image' | 'video' | 'audio' | 'file' };
type SupportMessage = {
  id: string; senderId: string; senderRole: 'student' | 'admin' | 'root';
  senderName: string; text: string; attachment?: SupportAttachment; createdAt?: unknown;
};

const MAX_ATTACHMENT_BYTES = 30 * 1024 * 1024;
const ALLOWED_TYPES = /^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm|quicktime)|audio\/(mpeg|mp4|webm|ogg|wav)|application\/(pdf|zip|vnd\.openxmlformats-officedocument\.wordprocessingml\.document|vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet)|text\/plain)$/i;

function attachmentKind(type: string): SupportAttachment['kind'] {
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'audio';
  return 'file';
}

function SupportMessageView({ message, mine }: { message: SupportMessage; mine: boolean }) {
  const file = message.attachment;
  const [mediaUrl, setMediaUrl] = useState('');
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setMediaUrl('');
    if (!file?.url) return;
    const workerBase = (import.meta.env.VITE_SUPPORT_FILES_URL as string | undefined)?.replace(/\\/+$/, '');
    if (!workerBase || !file.url.startsWith(`${workerBase}/file/`)) { setMediaUrl(file.url); return; }
    void (async () => {
      try {
        const user = auth.currentUser;
        if (!user) return;
        const token = await user.getIdToken();
        const result = await fetch(file.url, { headers: { Authorization: `Bearer ${token}` } });
        if (!result.ok) throw new Error('Attachment could not be loaded.');
        const createdUrl = URL.createObjectURL(await result.blob());
        if (active) { objectUrl = createdUrl; setMediaUrl(createdUrl); }
        else URL.revokeObjectURL(createdUrl);
      } catch (error) {
        console.warn('Support attachment load failed:', error);
      }
    })();
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [file?.url]);
  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[min(88%,42rem)] rounded-2xl px-4 py-3 shadow-sm ${mine ? 'bg-blue-600 text-white rounded-br-md' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-bl-md'}`}>
        <div className={`mb-1 text-[11px] font-semibold ${mine ? 'text-blue-100' : 'text-slate-500'}`}>{message.senderName} · {message.senderRole}</div>
        {message.text && <p className="whitespace-pre-wrap break-words text-sm">{message.text}</p>}
        {file && (
          <div className="mt-2 overflow-hidden rounded-xl">
            {file.kind === 'image' && (mediaUrl ? <a href={mediaUrl} target="_blank" rel="noreferrer"><img src={mediaUrl} alt={file.name} className="max-h-72 max-w-full rounded-lg object-contain" /></a> : <p className="text-xs opacity-70">Loading image…</p>)}
            {file.kind === 'video' && (mediaUrl ? <video src={mediaUrl} controls preload="metadata" className="max-h-72 max-w-full rounded-lg" /> : <p className="text-xs opacity-70">Loading video…</p>)}
            {file.kind === 'audio' && (mediaUrl ? <audio src={mediaUrl} controls preload="metadata" className="max-w-full" /> : <p className="text-xs opacity-70">Loading audio…</p>)}
            {file.kind === 'file' && (mediaUrl ? <a href={mediaUrl} download={file.name} className={`flex items-center gap-2 text-sm underline ${mine ? 'text-white' : 'text-blue-600 dark:text-blue-300'}`}><FileText size={18}/>{file.name}</a> : <p className="text-xs opacity-70">Loading file…</p>)}
            <div className={`mt-1 text-[10px] ${mine ? 'text-blue-100' : 'text-slate-500'}`}>{file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB</div>
          </div>
        )}
      </div>
    </div>
  );
}

export function LiveSupportPage() {
  const { firebaseUser, profile, role, permissions, navigate } = usePlatform();
  const isStaff = role === 'root' || (role === 'admin' && permissions.includes('manage_support'));
  const [conversations, setConversations] = useState<SupportConversation[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const selected = useMemo(() => conversations.find((c) => c.id === selectedId) || null, [conversations, selectedId]);

  useEffect(() => {
    if (!firebaseUser) return;
    const base = collection(db, 'support_conversations');
    const q = isStaff ? query(base) : query(base, where('ownerId', '==', firebaseUser.uid));
    return onSnapshot(q, (snap) => {
      const next = snap.docs.map((d) => ({ id: d.id, ...d.data() } as SupportConversation));
      next.sort((a, b) => {
        const at = a.lastMessageAt && typeof (a.lastMessageAt as {toMillis?:()=>number}).toMillis === 'function' ? (a.lastMessageAt as {toMillis:()=>number}).toMillis() : 0;
        const bt = b.lastMessageAt && typeof (b.lastMessageAt as {toMillis?:()=>number}).toMillis === 'function' ? (b.lastMessageAt as {toMillis:()=>number}).toMillis() : 0;
        return bt - at;
      });
      setConversations(next);
      if (!isStaff && next[0] && !selectedId) setSelectedId(next[0].id);
      if (selectedId && !next.some((c) => c.id === selectedId)) setSelectedId('');
    }, (e) => setError(e.message));
  }, [firebaseUser, isStaff, selectedId]);

  useEffect(() => {
    if (!selectedId) { setMessages([]); return; }
    const q = query(collection(db, 'support_conversations', selectedId, 'messages'), orderBy('createdAt', 'asc'));
    return onSnapshot(q, (snap) => setMessages(snap.docs.map((d) => ({ id: d.id, ...d.data() } as SupportMessage))), (e) => setError(e.message));
  }, [selectedId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const chooseFile = (file?: File) => {
    if (!file) return;
    if (!ALLOWED_TYPES.test(file.type.split(';')[0])) { setError('This file type is not supported.'); return; }
    if (file.size <= 0 || file.size > MAX_ATTACHMENT_BYTES) { setError('Files must be smaller than 30 MB.'); return; }
    setError('');
    setPendingFile(file);
  };

  const startRecording = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('Voice recording is not supported in this browser.');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        const recordingType = (recorder.mimeType || 'audio/webm').split(';')[0];
        const blob = new Blob(chunksRef.current, { type: recordingType });
        const extension = recordingType === 'audio/mp4' ? 'm4a' : 'webm';
        const voice = new File([blob], `voice-message-${Date.now()}.${extension}`, { type: recordingType });
        chooseFile(voice);
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
      };
      recorder.start();
      setRecording(true);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not start microphone.'); }
  };

  const stopRecording = () => recorderRef.current?.state === 'recording' && recorderRef.current.stop();

  const sendMessage = async () => {
    if (!firebaseUser || sending || (!draft.trim() && !pendingFile)) return;
    setSending(true); setError('');
    try {
      let conversationId = selectedId;
      if (!conversationId) {
        if (isStaff) throw new Error('Select a student conversation first.');
        const newRef = doc(collection(db, 'support_conversations'));
        conversationId = newRef.id;
        await setDoc(newRef, {
          ownerId: firebaseUser.uid,
          ownerName: profile?.displayName || firebaseUser.displayName || 'Student',
          ownerEmail: firebaseUser.email || '',
          status: 'open',
          lastMessage: draft.trim() || pendingFile?.name || 'Attachment',
          lastMessageAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setSelectedId(conversationId);
      }
      let attachment: SupportAttachment | undefined;
      if (pendingFile) {
        const workerUrl = (import.meta.env.VITE_SUPPORT_FILES_URL as string | undefined)?.replace(/\/+$/, '');
        if (!workerUrl) throw new Error('Support file storage is not configured. Set VITE_SUPPORT_FILES_URL to your deployed Cloudflare Worker URL.');
        const token = await firebaseUser.getIdToken();
        const fileId = crypto.randomUUID();
        const uploadUrl = `${workerUrl}/upload/${encodeURIComponent(conversationId)}/${encodeURIComponent(firebaseUser.uid)}/${encodeURIComponent(fileId)}`;
        const uploaded = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': pendingFile.type,
            'X-File-Name': pendingFile.name,
          },
          body: pendingFile,
        });
        const uploadResult = await uploaded.json().catch(() => ({})) as { error?: string; size?: number; url?: string; contentType?: string };
        if (!uploaded.ok || !uploadResult.url) throw new Error(uploadResult.error || `File upload failed (HTTP ${uploaded.status}).`);
        attachment = {
          name: pendingFile.name.slice(0, 160), contentType: uploadResult.contentType || pendingFile.type,
          size: uploadResult.size || pendingFile.size, url: uploadResult.url, kind: attachmentKind(pendingFile.type),
        };
      }
      const senderRole = isStaff ? (role === 'root' ? 'root' : 'admin') : 'student';
      await addDoc(collection(db, 'support_conversations', conversationId, 'messages'), {
        senderId: firebaseUser.uid,
        senderRole,
        senderName: profile?.displayName || firebaseUser.displayName || (isStaff ? 'Support team' : 'Student'),
        text: draft.trim().slice(0, 5000),
        ...(attachment ? { attachment } : {}),
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'support_conversations', conversationId), {
        lastMessage: draft.trim().slice(0, 160) || (attachment ? attachment.name : 'Attachment'),
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        status: 'open',
      });
      setDraft(''); setPendingFile(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Message could not be sent.'); }
    finally { setSending(false); }
  };

  const chat = (
    <div className="grid min-h-[65vh] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 md:grid-cols-[280px_minmax(0,1fr)]">
      <aside className={`${selectedId ? 'hidden md:block' : 'block'} border-b border-slate-200 dark:border-slate-800 md:border-b-0 md:border-r`}>
        <div className="border-b border-slate-200 p-4 dark:border-slate-800"><h2 className="font-bold">{isStaff ? 'Support inbox' : 'Your support conversation'}</h2><p className="mt-1 text-xs text-slate-500">{isStaff ? 'Students waiting for assistance' : 'Our team usually replies here.'}</p></div>
        <div className="max-h-[55vh] overflow-y-auto">
          {conversations.map((c) => <button key={c.id} onClick={() => setSelectedId(c.id)} className={`w-full border-b border-slate-100 p-4 text-left hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800 ${selectedId === c.id ? 'bg-blue-50 dark:bg-blue-950/30' : ''}`}>
            <div className="flex items-center justify-between gap-2"><span className="truncate text-sm font-semibold">{isStaff ? c.ownerName : 'Porikkha Ghor Support'}</span><span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] text-emerald-700">{c.status}</span></div>
            {isStaff && <p className="mt-1 truncate text-[11px] text-slate-500">{c.ownerEmail}</p>}
            <p className="mt-1 truncate text-xs text-slate-500">{c.lastMessage || 'Start a conversation'}</p>
          </button>)}
          {!conversations.length && <p className="p-5 text-sm text-slate-500">{isStaff ? 'No support conversations yet.' : 'Send a message to start a live support conversation.'}</p>}
        </div>
      </aside>
      <section className={`${!selectedId && conversations.length ? 'hidden md:flex' : 'flex'} min-h-[65vh] min-w-0 flex-col`}>
        {selected ? <div className="flex items-center gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
          <button className="md:hidden" onClick={() => setSelectedId('')} aria-label="Back to conversations"><ArrowLeft size={18}/></button>
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-blue-100 text-blue-700"><Headphones size={18}/></div>
          <div className="min-w-0"><h3 className="truncate text-sm font-bold">{isStaff ? selected.ownerName : 'পরীক্ষা ঘর · Live Support'}</h3><p className="text-[11px] text-slate-500">{isStaff ? selected.ownerEmail : 'Student support team'}</p></div>
        </div> : <div className="flex flex-1 flex-col items-center justify-center p-8 text-center"><MessageCircle size={34} className="mb-3 text-blue-500"/><h3 className="font-bold">{isStaff ? 'Choose a conversation' : 'How can we help?'}</h3><p className="mt-1 max-w-sm text-sm text-slate-500">{isStaff ? 'Select a student from the inbox.' : 'Ask about classes, exams, payments, or your account.'}</p></div>}
        <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-slate-50/70 p-4 dark:bg-slate-950/40">
          {messages.map((m) => <SupportMessageView key={m.id} message={m} mine={m.senderId === firebaseUser?.uid}/>)}
        </div>
        {(selected || (!isStaff && !conversations.length)) && <div className="border-t border-slate-200 p-3 dark:border-slate-800">
          {pendingFile && <div className="mb-2 flex items-center justify-between rounded-xl bg-blue-50 px-3 py-2 text-xs text-blue-800 dark:bg-blue-950/40 dark:text-blue-200"><span className="truncate">{pendingFile.name} · {(pendingFile.size/1024/1024).toFixed(2)} MB</span><button onClick={() => setPendingFile(null)} aria-label="Remove attachment"><X size={16}/></button></div>}
          {error && <p className="mb-2 text-xs text-rose-600">{error}</p>}
          <div className="flex items-end gap-2">
            <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/mp4,audio/webm,audio/ogg,audio/wav,application/pdf,application/zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/plain" className="hidden" onChange={(e) => chooseFile(e.target.files?.[0])}/>
            <button type="button" onClick={() => fileInputRef.current?.click()} className="rounded-xl border border-slate-200 p-2.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300" title="Attach a file"><Paperclip size={18}/></button>
            <button type="button" onClick={recording ? stopRecording : startRecording} className={`rounded-xl border p-2.5 ${recording ? 'border-rose-300 bg-rose-50 text-rose-600' : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'}`} title={recording ? 'Stop recording' : 'Record voice message'}>{recording ? <Square size={18}/> : <Mic size={18}/>}</button>
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} maxLength={5000} placeholder="Write your message…" className="max-h-36 min-h-11 flex-1 resize-y rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-400 dark:border-slate-700 dark:bg-slate-800" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendMessage(); }}}/>
            <button type="button" disabled={sending || (!draft.trim() && !pendingFile)} onClick={() => void sendMessage()} className="rounded-xl bg-blue-600 p-3 text-white hover:bg-blue-700 disabled:opacity-50" title="Send message"><Send size={18}/></button>
          </div>
          <p className="mt-2 text-[10px] text-slate-400">Images, video, audio and documents · up to 30 MB · microphone permission required for voice notes</p>
        </div>}
      </section>
    </div>
  );

  if (role === 'admin' && !isStaff) return <div className="grid min-h-screen place-items-center bg-slate-50 p-6 text-slate-900 dark:bg-slate-950 dark:text-slate-100"><div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900"><Headphones className="mx-auto mb-3 text-slate-400" size={32}/><h1 className="text-lg font-bold">Support inbox access required</h1><p className="mt-2 text-sm text-slate-500">Ask a Root user to grant the Manage Live Support permission.</p><button onClick={() => navigate('/admin')} className="mt-4 text-sm font-semibold text-blue-600">Back to Admin Console</button></div></div>;
  if (isStaff) return <div className="min-h-screen bg-slate-50 p-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100 sm:p-6"><div className="mx-auto max-w-7xl"><div className="mb-5 flex items-center justify-between"><div><p className="text-xs font-bold uppercase tracking-widest text-blue-600">পরীক্ষা ঘর</p><h1 className="text-2xl font-black">Live Support</h1><p className="text-sm text-slate-500">Reply to student questions in real time.</p></div><button onClick={() => navigate(role === 'root' ? '/root' : '/admin')} className="text-sm text-blue-600">Back to console</button></div>{chat}</div></div>;
  return <StudentShell title="Live Support" breadcrumb="Help & Support"><div className="mx-auto max-w-6xl space-y-4"><div><p className="text-sm text-slate-500">Chat with the Porikkha Ghor support team.</p></div>{chat}</div></StudentShell>;
}
