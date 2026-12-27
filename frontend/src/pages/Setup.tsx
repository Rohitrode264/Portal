import { useState } from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { api } from '../lib/api';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';

export function SetupPage() {
  const [formData, setFormData] = useState({ name: '', email: '', phone: '', password: '' });
  const [isLoading, setIsLoading] = useState(false);
  const [successData, setSuccessData] = useState<{ cpId: string } | null>(null);
  const navigate = useNavigate();

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsLoading(true);
      const res = await api.post('/setup/admin', formData);
      setSuccessData(res.data.data);
      toast.success('Admin created successfully!');
    } catch (error: unknown) {
      const msg =
        (error as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Setup failed';
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-dvh flex items-center justify-center bg-surface text-on-surface p-4 sm:p-6">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-[28px] shadow-xl p-6 sm:p-8"
      >
        <div className="flex flex-col items-center mb-7">
          <div className="w-14 h-14 bg-primary-container rounded-2xl flex items-center justify-center mb-4 text-on-primary-container">
            <ShieldCheck size={28} />
          </div>
          <h1 className="text-2xl font-bold text-on-surface">Portal Setup</h1>
          <p className="text-on-surface-variant mt-1.5 text-center text-sm leading-relaxed">
            Create the first administrator account for Merit.
          </p>
        </div>

        {successData ? (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center space-y-5">
            <div className="p-6 bg-surface-container-low rounded-2xl border border-outline-variant">
              <p className="text-xs font-medium text-on-surface-variant mb-1">Your Admin ID is</p>
              <p className="text-3xl font-bold text-on-surface font-mono tracking-tight">{successData.cpId}</p>
            </div>
            <Button onClick={() => navigate('/login')} className="w-full" size="lg">
              Go to Sign in
            </Button>
          </motion.div>
        ) : (
          <form onSubmit={handleSetup} className="flex flex-col gap-3.5">
            <Input
              label="Full Name"
              placeholder="e.g. System Admin"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            />
            <Input
              label="Email Address"
              type="email"
              placeholder="admin@school.com"
              required
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
            />
            <Input
              label="Phone Number"
              type="tel"
              placeholder="+91..."
              required
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
            />
            <Input
              label="Secure Password"
              type="password"
              placeholder="Minimum 6 characters"
              required
              value={formData.password}
              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
            />
            <div className="pt-2">
              <Button type="submit" isLoading={isLoading} className="w-full" size="lg">
                Create Admin Account
              </Button>
            </div>
          </form>
        )}
      </motion.div>
    </div>
  );
}
