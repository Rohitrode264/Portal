import { motion } from 'framer-motion';
import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export function PrivacyPage() {
  const navigate = useNavigate();

  return (
    <div className="min-h-dvh bg-surface text-on-surface">
      {/* Header */}
      <header className="bg-surface/95 backdrop-blur-md border-b border-outline-variant sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="w-10 h-10 -ml-2 rounded-full hover:bg-surface-container flex items-center justify-center transition-colors text-on-surface-variant cursor-pointer"
            >
              <ArrowLeft size={20} />
            </button>
            <div className="flex items-center gap-2">
              <img src="/images/merit_logo.png" alt="Merit" className="w-9 h-9 rounded-lg object-contain" />
              <span className="font-bold text-on-surface text-base">Merit</span>
            </div>
          </div>
        </div>
      </header>

      {/* Content */}
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10 md:py-14">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
        >
          <div className="mb-10">
            <h1 className="text-3xl md:text-4xl font-bold text-on-surface tracking-tight mb-3">Privacy Policy</h1>
            <p className="text-on-surface-variant text-sm font-medium">Last updated: {new Date().toLocaleDateString()}</p>
          </div>

          <div className="space-y-8 text-on-surface-variant leading-relaxed text-[15px]">
            <section>
              <h2 className="text-2xl font-bold text-gray-900 mb-4">1. Introduction</h2>
              <p>
                At Merit by New Career Point, we take your privacy seriously. This Privacy Policy explains how we collect, use, and protect your personal information when you use our educational testing platform.
              </p>
            </section>

            <section>
              <h2 className="text-2xl font-bold text-gray-900 mb-4">2. Information We Collect</h2>
              <p className="mb-4">We collect information that you provide directly to us, including:</p>
              <ul className="list-disc pl-6 space-y-3">
                <li><strong>Account Information:</strong> Name, CP ID, email address, and role (student, teacher, etc.).</li>
                <li><strong>Academic Data:</strong> Examination answers, scores, performance metrics, and course progress.</li>
                <li><strong>Usage Information:</strong> Device information, IP addresses, and interaction logs within the platform.</li>
              </ul>
            </section>

            <section>
              <h2 className="text-2xl font-bold text-gray-900 mb-4">3. How We Use Your Information</h2>
              <p className="mb-4">We use the collected information for the following purposes:</p>
              <ul className="list-disc pl-6 space-y-3">
                <li>To provide, maintain, and improve our educational services.</li>
                <li>To evaluate student performance and generate academic reports.</li>
                <li>To communicate important updates, exam schedules, and results.</li>
                <li>To ensure platform security and prevent academic dishonesty.</li>
              </ul>
            </section>

            <section>
              <h2 className="text-2xl font-bold text-gray-900 mb-4">4. Data Sharing and Disclosure</h2>
              <p>
                We do not sell or rent your personal information to third parties. Academic records and performance data may be shared with authorized teachers, administrators, and parents/guardians as part of the educational process within New Career Point.
              </p>
            </section>

            <section>
              <h2 className="text-2xl font-bold text-gray-900 mb-4">5. Data Security</h2>
              <p>
                We implement robust security measures to protect your personal information from unauthorized access, alteration, disclosure, or destruction. However, no method of transmission over the internet or electronic storage is 100% secure.
              </p>
            </section>

            <section>
              <h2 className="text-2xl font-bold text-gray-900 mb-4">6. Contact Us</h2>
              <p>
                If you have any questions or concerns about this Privacy Policy, please contact the administration at New Career Point.
              </p>
            </section>
          </div>
        </motion.div>
      </main>

      <footer className="py-8 px-4 text-center text-xs text-on-surface-variant border-t border-outline-variant max-w-3xl mx-auto">
        &copy; {new Date().getFullYear()} Merit by New Career Point. All rights reserved.
      </footer>
    </div>
  );
}
