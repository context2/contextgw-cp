// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Card, Stack, Text, TextInput } from '../ui/kit';
import { useState } from 'react';
import { ApiError, ERRORS, failure } from '../errors';
import { CodeBlock, errorToast } from '../ui';
import { Logo } from '../ui/Logo';
import { notice } from '../ui/notices';
import { HANDLE } from './shared';

// The public sign-up page: an organization on the default plan and its first admin token, with no operator sign-in
export default function Signup() {
  const [form, setForm] = useState({ tenant_id: '', name: '', email: '' });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ gateway: string; token: string } | null>(null);
  const valid = HANDLE.test(form.tenant_id) && form.name.trim() && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email);
  const submit = async () => {
    setBusy(true);
    try {
      const reply = await fetch('/api/public/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(form) });
      const data = await reply.json().catch(() => ({}));
      if (!reply.ok) throw failure(reply.status, data);
      setDone(data);
    } catch (e) {
      notice(errorToast(e instanceof TypeError ? new ApiError(ERRORS.offline) : e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="signup">
      <div className="card-box">
        <div style={{ marginBottom: 20 }}><Logo size={28} /></div>
        <Card padding="xl">
          {done ? (
            <Stack gap="sm">
              <Text component="h1" size="lg" fw={600}>Your account is ready</Text>
              <Text size="sm" c="dimmed">Use this token with the gateway at {done.gateway}. It is shown once.</Text>
              <CodeBlock code={done.token} />
            </Stack>
          ) : (
            <Stack gap="md">
              <div><Text component="h1" size="lg" fw={600}>Create your account</Text><Text size="sm" c="dimmed">You get an organization and a first admin token.</Text></div>
              <TextInput label="Organization Handle" description="Lowercase letters, digits and hyphens." value={form.tenant_id}
                error={form.tenant_id && !HANDLE.test(form.tenant_id) ? 'Not a valid handle' : undefined}
                onChange={(e) => setForm({ ...form, tenant_id: e.currentTarget.value })} autoFocus />
              <TextInput label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.currentTarget.value })} />
              <TextInput label="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.currentTarget.value })} />
              <Button loading={busy} disabled={!valid} onClick={submit}>Create Account</Button>
            </Stack>
          )}
        </Card>
      </div>
    </main>
  );
}
