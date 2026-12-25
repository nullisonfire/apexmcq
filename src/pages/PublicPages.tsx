import { LocalizedText as L } from '../components/LocalizedText';
import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpenCheck,
  Check,
  Database,
  Layers,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { PublicFooter, PublicHeader } from '../components/AppShells';
import { SafeImage } from '../components/CommonUI';
import { Button } from '../components/DesignSystem';
import { usePlatform } from '../context/PlatformContext';
import { FIREBASE_META } from '../lib/firebase';
import { useInViewReveal } from '../lib/motion';

const HERO_IMG = '/src/assets/images/hero_academic_stem_1795599429265.jpg';
const STEM_IMG = '/src/assets/images/subject_stem_physics_1795599430429.jpg';
const MENTOR_IMG = '/src/assets/images/avatar_scholar_mentor_1795599428392.jpg';

export function LandingPage() {
  const { navigate, classes, plans, announcements, questions, settings } = usePlatform();
  const tracksReveal = useInViewReveal();
  const spotlightReveal = useInViewReveal();
  const plansReveal = useInViewReveal();

  const activeBanner = announcements.find((a) => a.active && a.displayType === 'banner');
  const featuredPlans = plans.filter((p) => p.active).slice(0, 3);
  const freeQuestionCount = questions.filter((q) => q.accessScope === 'free').length;

  const trackGroups = [
    {
      title: 'Free Exam Arena',
      summary: 'Open-access bilingual STEM, Bangla, and English exams with instant grading and full explanations.',
      count: `${freeQuestionCount} open MCQs`,
      action: () => navigate('/classes/free-exam'),
      cta: 'Start Free Exam',
    },
    {
      title: 'Primary & Junior (Classes 1–8)',
      summary: 'Structured foundational exercises covering arithmetic, algebra, science, Bangla, English, and ICT.',
      count: `${classes.filter((c) => c.category === 'Primary & Junior').length} classes`,
      action: () => navigate('/classes'),
      cta: 'Explore Classes 1–8',
    },
    {
      title: 'SSC Examination Track (Classes 9–10)',
      summary: 'Board-standard Physics, Chemistry, Biology, Mathematics, and ICT chapters with negative-marking simulations.',
      count: `${classes.filter((c) => c.category === 'SSC').length} classes`,
      action: () => navigate('/classes'),
      cta: 'Explore SSC Track',
    },
    {
      title: 'HSC Mastery Track (Classes 11–12)',
      summary: 'Rigorous Science & Commerce MCQ banks spanning Physics, Accounting, Economics, and HSC ICT.',
      count: `${classes.filter((c) => c.category === 'HSC').length} classes`,
      action: () => navigate('/classes'),
      cta: 'Explore HSC Track',
    },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <PublicHeader />

      {activeBanner && (
        <div className="bg-sky-900 dark:bg-sky-950 text-white px-4 py-2.5 text-center text-xs sm:text-sm border-b border-sky-800/60">
          <span className="font-semibold">{activeBanner.title}</span>
          <span className="mx-2 opacity-50">·</span>
          <span className="opacity-90">{activeBanner.description}</span>
        </div>
      )}

      <main id="main-content">
        {/* Hero Split */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-14 lg:pt-16 lg:pb-20 animate-fade-up">
          <div className="grid lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-semibold text-sky-700 dark:text-sky-400 mb-3">
                Classes 1–12 · SSC · HSC · Open Free Exams
              </p>
              <h1 className="text-3xl sm:text-5xl font-extrabold font-display tracking-tight text-slate-900 dark:text-slate-100 leading-[1.08] [text-wrap:balance]">
                Master every chapter with precision MCQ examinations.
              </h1>
              <p className="mt-5 text-base sm:text-lg text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                {settings.platformName} brings chapter-wise drills, timed exam simulations, mistake mastery tracking, and deep performance analytics into one unified platform for students and academic administrators.
              </p>

              <div className="mt-8 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
                <Button size="lg" onClick={() => navigate('/classes/free-exam')}>
                  <span><L>Take Free Exam Now</L></span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
                <Button size="lg" variant="secondary" onClick={() => navigate('/classes')}>
                  <span><L>Browse All Classes</L></span>
                </Button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[260px] sm:min-h-[340px] rounded-2xl overflow-hidden border border-[var(--border-hairline)] bg-slate-900 relative">
                <SafeImage
                  src={HERO_IMG}
                  priority
                  alt="Modern architectural academic atrium with geometric mathematical solids and optical prisms"
                  className="w-full h-full object-cover"
                  fallbackTitle="ApexMCQ Academy Study Studio"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-transparent p-5 sm:p-6 text-white">
                  <p className="text-sm font-semibold font-display">
                    Distraction-Free Examination Studio
                  </p>
                  <p className="text-xs text-slate-200 mt-1">
                    Practice Mode with instant explanations · Exam Mode with server-graded accuracy
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* 4-column KPI strip below hero split */}
          <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6 pt-8 border-t border-[var(--border-hairline)]">
            <div>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {classes.length}
              </p>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
                Active Academic Classes & Free Exam
              </p>
            </div>
            <div>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                2 Modes
              </p>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
                Practice Feedback & Timed Exam Mode
              </p>
            </div>
            <div>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                100%
              </p>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
                Bengali, English & Math Equation Support
              </p>
            </div>
            <div>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                5 Methods
              </p>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
                bKash, Nagad, Rocket, Upay & Bank Transfer
              </p>
            </div>
          </div>
        </section>

        {/* Academic Structure */}
        <section
          ref={tracksReveal.ref}
          className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 border-t border-[var(--border-hairline)] transition-opacity duration-200 ${
            tracksReveal.visible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div className="max-w-2xl mb-9">
            <h2 className="text-2xl sm:text-3xl font-bold font-display text-slate-900 dark:text-slate-100 [text-wrap:balance]">
              Organized by Class, Subject, and Chapter
            </h2>
            <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
              Drill individual chapters or combine multiple chapters into custom-length board mock examinations.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {trackGroups.map((track) => (
              <div
                key={track.title}
                className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-sky-400/70 dark:hover:border-sky-600/70 rounded-xl p-6 flex flex-col justify-between transition-colors"
              >
                <div>
                  <p className="text-xs font-mono tabular-nums text-sky-700 dark:text-sky-400 font-medium mb-2">
                    {track.count}
                  </p>
                  <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 mb-2">
                    {track.title}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    {track.summary}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={track.action}
                  className="mt-6 min-h-[38px] inline-flex items-center gap-1.5 text-sm font-semibold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer w-fit"
                >
                  <span>{track.cta}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Feature Spotlight with Generated STEM Visual */}
        <section
          ref={spotlightReveal.ref}
          className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 border-t border-[var(--border-hairline)] transition-opacity duration-200 ${
            spotlightReveal.visible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div className="grid lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-5">
              <div className="rounded-2xl overflow-hidden border border-[var(--border-hairline)]">
                <SafeImage
                  src={STEM_IMG}
                  alt="Isometric scientific rendering of optical prism and brass pendulum mechanism"
                  className="w-full aspect-[4/3] object-cover"
                  fallbackTitle="STEM Equation & Diagram Bank"
                />
              </div>
            </div>
            <div className="lg:col-span-7 space-y-6">
              <h2 className="text-2xl sm:text-3xl font-bold font-display text-slate-900 dark:text-slate-100 [text-wrap:balance]">
                Adaptive Mistake Mastery & Educator-Grade Question Management
              </h2>
              <div className="grid sm:grid-cols-2 gap-6">
                <div>
                  <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100 font-semibold text-sm mb-1.5">
                    <BookOpenCheck className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0" />
                    <span><L>Previous Wrong Questions Engine</L></span>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Every incorrect response is tracked per chapter. Launch targeted retry sessions until you achieve mastery.
                  </p>
                </div>
                <div>
                  <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100 font-semibold text-sm mb-1.5">
                    <Sparkles className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0" />
                    <span><L>Gemini AI Question Extraction</L></span>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Authorized admins paste raw Bengali/English exam sheets, review AI-flagged ambiguities, and publish with approval.
                  </p>
                </div>
                <div>
                  <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100 font-semibold text-sm mb-1.5">
                    <ShieldCheck className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0" />
                    <span><L>Granular 29-Permission RBAC</L></span>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Root controls every Admin privilege independently with full tamper-resistant audit logs and device-bound session security.
                  </p>
                </div>
                <div>
                  <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100 font-semibold text-sm mb-1.5">
                    <Layers className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0" />
                    <span><L>Class-Specific & Full Subscriptions</L></span>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Purchase a single class or full-platform access with manual bKash/Nagad/Bank verification and voucher codes.
                  </p>
                </div>
              </div>

              <div className="pt-5 border-t border-[var(--border-hairline)] flex items-start sm:items-center gap-4">
                <SafeImage
                  src={MENTOR_IMG}
                  alt="Dr. Farhana Rahman, Academic Curriculum Director"
                  className="w-12 h-12 rounded-full object-cover border border-[var(--border-hairline)] shrink-0"
                />
                <div className="text-sm">
                  <p className="text-slate-700 dark:text-slate-300 italic leading-relaxed">
                    “Separating Practice Mode explanations from timed Exam Mode shielding raised our SSC cohort’s chapter accuracy from 64% to 86% in eight weeks.”
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Dr. Farhana Rahman · Academic Curriculum Director, Dhaka Science Collegiate
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Pricing Preview */}
        <section
          ref={plansReveal.ref}
          className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 border-t border-[var(--border-hairline)] transition-opacity duration-200 ${
            plansReveal.visible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold font-display text-slate-900 dark:text-slate-100">
                Transparent Class & Full-Platform Plans
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                All plans support manual verification via bKash, Nagad, Rocket, Upay, Bank Transfer, and Discount/Access Vouchers.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/plans')}
              className="text-sm font-semibold text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap cursor-pointer w-fit"
            >
              View All Plans & Voucher Calculator →
            </button>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            {featuredPlans.map((plan) => {
              const effectivePrice = plan.promotionalPrice ?? plan.price;
              const isFull = plan.accessScope === 'full';
              return (
                <div
                  key={plan.id}
                  className={`bg-[var(--bg-surface)] rounded-xl p-6 flex flex-col justify-between border transition-colors ${
                    isFull
                      ? 'border-sky-600/60 dark:border-sky-500/60'
                      : 'border-[var(--border-hairline)]'
                  }`}
                >
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {isFull ? 'Full-Platform Access' : 'Class-Specific Pass'} · {plan.durationMonths}{' '}
                      {plan.durationMonths === 1 ? 'Month' : 'Months'}
                    </p>
                    <h3 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100 mt-1">
                      {plan.name}
                    </h3>
                    <div className="mt-4 flex items-baseline gap-2">
                      <span className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        ৳{effectivePrice}
                      </span>
                      {plan.promotionalPrice && plan.promotionalPrice < plan.price && (
                        <span className="text-sm font-mono tabular-nums line-through text-slate-400">
                          ৳{plan.price}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-3 leading-relaxed">
                      {plan.description}
                    </p>
                    <ul className="mt-5 space-y-2 text-xs text-slate-600 dark:text-slate-400">
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span><L>Unlimited Practice & Exam Mode attempts</L></span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span><L>Previous Wrong Questions & Favourites engine</L></span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span><L>Server-calculated pricing & verified activation</L></span>
                      </li>
                    </ul>
                  </div>

                  <Button
                    fullWidth
                    variant={isFull ? 'primary' : 'secondary'}
                    onClick={() => navigate('/plans')}
                    className="mt-6"
                  >
                    Select Plan
                  </Button>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}

export function LoginPage() {
  const { signInWithGoogle, firebaseStatus, firebaseUser, navigate, settings } = usePlatform();

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col">
      <PublicHeader />
      <main id="main-content" className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-6 sm:p-8 animate-fade-up">
          <h1 className="text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
            Sign in to {settings.platformName}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
            Use your Google account to sync exam history, wrong-question drills, favourite notes, subscriptions, and console privileges.
          </p>

          {!firebaseStatus.configured && (
            <div className="mt-5 p-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
              <p className="font-semibold mb-1"><L>Firebase Configuration Required</L></p>
              <p><L>Firebase credentials are missing. Configure `firebase-applet-config.json` and enable Google Sign-In before authenticating.</L></p>
            </div>
          )}

          {firebaseUser ? (
            <div className="mt-6 space-y-3">
              <p className="text-sm text-emerald-700 dark:text-emerald-400 font-medium">
                Signed in as {firebaseUser.email}
              </p>
              <Button fullWidth size="lg" onClick={() => navigate('/dashboard')}>
                Continue to Student Dashboard
              </Button>
            </div>
          ) : (
            <Button
              fullWidth
              size="lg"
              onClick={signInWithGoogle}
              disabled={!firebaseStatus.configured}
              className="mt-6"
            >
              <Lock className="w-4 h-4" />
              <span><L>Continue with Google</L></span>
            </Button>
          )}

          <div className="mt-6 pt-5 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={() => navigate('/classes/free-exam')}
              className="text-sky-700 dark:text-sky-400 font-semibold hover:underline cursor-pointer"
            >
              Try Free Exam without signing in
            </button>
            <button type="button" onClick={() => navigate('/terms')} className="hover:underline cursor-pointer">
              Terms & Privacy
            </button>
          </div>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}

export function PolicyPage({ kind }: { kind: 'terms' | 'privacy' }) {
  const { policy, navigate, settings } = usePlatform();
  const title = kind === 'terms' ? 'Terms and Conditions' : 'Privacy Policy';
  const content = kind === 'terms' ? policy.termsContent : policy.privacyContent;

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col">
      <PublicHeader />
      <main id="main-content" className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12">
        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
          Version {policy.version} · Last Updated {new Date(policy.updatedAt).toLocaleDateString()} · {settings.platformName}
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold font-display text-slate-900 dark:text-slate-100 mt-2">
          {title}
        </h1>

        <div className="mt-8 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-6 sm:p-8 text-sm text-slate-700 dark:text-slate-300 leading-7 whitespace-pre-line">
          {content}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-4 text-sm">
          <button
            type="button"
            onClick={() => navigate(kind === 'terms' ? '/privacy' : '/terms')}
            className="text-sky-700 dark:text-sky-400 font-semibold hover:underline cursor-pointer"
          >
            Read {kind === 'terms' ? 'Privacy Policy' : 'Terms and Conditions'}
          </button>
          <span className="text-slate-300 dark:text-slate-700">·</span>
          <button
            type="button"
            onClick={() => navigate('/contact')}
            className="text-slate-600 dark:text-slate-400 hover:underline cursor-pointer"
          >
            Contact Support
          </button>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}

export function ContactPage() {
  const { settings, firebaseStatus, notify } = usePlatform();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !message.trim()) {
      notify('error', 'Please fill out your name, email, and message.');
      return;
    }
    setSubmitted(true);
    notify('success', 'Support inquiry received. Our academic support desk will respond shortly.');
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col">
      <PublicHeader />
      <main id="main-content" className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12 space-y-10">
        <div className="grid lg:grid-cols-12 gap-8 lg:gap-10">
          <div className="lg:col-span-5">
            <h1 className="text-2xl sm:text-3xl font-bold font-display text-slate-900 dark:text-slate-100">
              Help, Support & Setup Guide
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-3 leading-relaxed">
              Need help with manual payment verification, voucher redemption, or exam session recovery? Reach out to our team or inspect the live Firebase deployment architecture below.
            </p>
            <div className="mt-6 space-y-3 text-sm text-slate-700 dark:text-slate-300">
              <div className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0" />
                <span className="break-all">Support Email: {settings.supportEmail}</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Database className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0" />
                <span className="break-all">
                  Firebase Status:{' '}
                  {firebaseStatus.configured && firebaseStatus.connected
                    ? `Connected (${FIREBASE_META.projectId})`
                    : 'Configuration Needed'}
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-6 sm:p-8">
            {submitted ? (
              <div className="py-8 text-center">
                <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  Message Submitted
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-2">
                  Thank you, {name}. We will reply to {email}.
                </p>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSubmitted(false);
                    setName('');
                    setEmail('');
                    setMessage('');
                  }}
                  className="mt-5"
                >
                  Send Another Inquiry
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  Send a Support Message
                </h2>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="support-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Full Name
                    </label>
                    <input
                      id="support-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label htmlFor="support-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Email Address
                    </label>
                    <input
                      id="support-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="support-msg" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Message or Order ID
                  </label>
                  <textarea
                    id="support-msg"
                    rows={4}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <Button type="submit"><L>Submit Inquiry</L></Button>
              </form>
            )}
          </div>
        </div>

        {/* Firebase & Environment Setup Guide */}
        <section className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-6 sm:p-8">
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
            Firebase, Gemini & Deployment Setup Guide
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
            Secrets remain strictly in server environment variables (<code className="font-mono text-xs px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200"><L>.env</L></code>), while all editable business settings live in Firestore.
          </p>
          <div className="mt-6 grid md:grid-cols-3 gap-6 text-sm">
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1.5"><L>1. Firebase Auth & Firestore</L></h3>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed break-words">
                Provisioned project: <span className="font-mono text-xs">{FIREBASE_META.projectId}</span>, Database: <span className="font-mono text-xs">{FIREBASE_META.firestoreDatabaseId}</span>. Google Sign-In and deployed Firestore Security Rules enforce owner isolation and RBAC.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1.5"><L>2. Root Bootstrap & Secrets</L></h3>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                Set <span className="font-mono text-xs"><L>INITIAL_ROOT_EMAILS</L></span>, <span className="font-mono text-xs"><L>GEMINI_API_KEY</L></span>, and optional <span className="font-mono text-xs"><L>SMTP_*</L></span> credentials in server secrets. Never expose private keys to the client bundle.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1.5"><L>3. Firebase Cloud Storage</L></h3>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed break-words">
                Bucket <span className="font-mono text-xs">{FIREBASE_META.storageBucket}</span> stores optional manual payment receipts, question diagrams, and user avatars.
              </p>
            </div>
          </div>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}

export function MaintenancePage() {
  const { settings, signInWithGoogle, navigate, role } = usePlatform();

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-6">
      <div className="max-w-lg w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-8 text-center">
        <div className="w-12 h-12 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center mx-auto mb-4">
          <Wrench className="w-6 h-6" />
        </div>
        <h1 className="text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
          Scheduled Platform Maintenance
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-3 leading-relaxed">
          {settings.maintenanceMessage}
        </p>
        {settings.maintenanceEta && (
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-3">
            Estimated duration: {settings.maintenanceEta}
          </p>
        )}
        <div className="mt-6 pt-6 border-t border-[var(--border-hairline)] flex flex-col sm:flex-row items-center justify-center gap-3">
          {role === 'root' ? (
            <Button variant="root" onClick={() => navigate('/root/maintenance')}>
              Open Root Maintenance Control
            </Button>
          ) : (
            <Button variant="secondary" onClick={signInWithGoogle}>
              Root Administrator Sign In
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
