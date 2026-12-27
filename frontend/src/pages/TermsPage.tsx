import { motion } from 'framer-motion';
import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export function TermsPage() {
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
            <h1 className="text-3xl md:text-4xl font-bold text-on-surface tracking-tight mb-3">Terms of Service</h1>
            <p className="text-on-surface-variant text-sm font-medium">Last updated: {new Date().toLocaleDateString()}</p>
          </div>

          <div className="space-y-8 text-on-surface-variant leading-relaxed text-[15px]">
            <section>
              <h2 className="text-2xl font-bold text-gray-900 mb-4">1. Acceptance of Terms</h2>
              <p>
                By accessing or using Merit by New Career Point ("the Platform"), you agree to be bound by these Terms of Service. If you disagree with any part of the terms, you may not access the Platform.
              </p>
            </section>

            <section>
              <h2 className="text-2xl font-bold text-gray-900 mb-4">2. Description of Service</h2>
              <p>
                Merit is an educational testing and learning management platform designed for students, teachers, and administrators. It provides tools for online examinations, performance tracking, and course management.
              </p>
            </section>

            <section>
              <h2 className="text-2xl font-bold text-gray-900 mb-4">3. User Conduct and Academic Integrity</h2>
              <p className="mb-4">Users agree to use the Platform only for lawful purposes. Specifically, students agree to:</p>
              <ul className="list-disc pl-6 space-y-3">
                <li>Maintain strict academic integrity during all examinations and assessments.</li>
                <li>Not use unauthorized aids or participate in cheating.</li>
                <li>Not attempt to circumvent the platform's security or proctoring features.</li>
                <li>Not share account credentials or access with third parties.</li>
              </ul>
            </section>

            <section>
              <h2 className="text-2xl font-bold text-gray-900 mb-4">4. Intellectual Property Rights</h2>
              <p>
                All content, including but not limited to test questions, study materials, logos, and software, is the property of New Career Point or its content suppliers and is protected by intellectual property laws. You may not reproduce, distribute, or create derivative works without explicit permission.
              </p>
            </section>

            <section>
              <h2 className="text-2xl font-bold text-gray-900 mb-4">5. Account Termination</h2>
              <p>
                We reserve the right to suspend or terminate your account at our sole discretion, without prior notice, for conduct that we believe violates these Terms of Service or is harmful to other users of the Platform, us, or third parties, or for any other reason.
              </p>
            </section>

            <section>
              <h2 className="text-2xl font-bold text-gray-900 mb-4">6. Limitation of Liability</h2>
              <p>
                Merit and New Career Point shall not be liable for any indirect, incidental, special, consequential, or punitive damages resulting from your access to or use of, or inability to access or use, the Platform.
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
