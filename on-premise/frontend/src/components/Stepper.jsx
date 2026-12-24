import { Check, Clock, Globe, X, Minus } from 'lucide-react';
import { formatDateTR, STEP_STATUS_TR } from '../api';

function stepCssClass(status) {
  if (status === 'APPROVED') return 'approved';
  if (status === 'ACTIVE') return 'active';
  if (status === 'REJECTED') return 'rejected';
  if (status === 'CANCELLED') return 'cancelled';
  return 'waiting';
}

function StepIcon({ status, order }) {
  if (status === 'APPROVED') return <Check size={13} strokeWidth={2.8} />;
  if (status === 'REJECTED') return <X size={13} strokeWidth={2.8} />;
  if (status === 'ACTIVE') return <Clock size={12} strokeWidth={2.5} />;
  if (status === 'CANCELLED') return <Minus size={12} />;
  return <span>{order}</span>;
}

export function HorizontalStepper({ steps = [] }) {
  return (
    <div className="stepper-horizontal" aria-label="Onay süreci adımları">
      {steps.map((step, idx) => {
        const cls = stepCssClass(step.status);
        return (
          <div key={step.id || idx} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <div className={`step-node ${cls}`}>
              <div className="step-circle">
                <StepIcon status={step.status} order={step.step_order} />
              </div>
              <div className="step-node-text">
                <div className="step-node-dept" title={step.department_name}>
                  {step.department_name}
                </div>
                <div className="step-node-person" title={step.approver_name}>
                  {step.approver_name}
                </div>
              </div>
            </div>
            {idx < steps.length - 1 && (
              <div className={`step-connector ${step.status === 'APPROVED' ? 'done' : ''}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function VerticalStepper({ steps = [] }) {
  return (
    <div className="vertical-steps">
      {steps.map((step) => {
        const cls = stepCssClass(step.status);
        const badgeCls =
          step.status === 'APPROVED'
            ? 'badge-success'
            : step.status === 'ACTIVE'
            ? 'badge-warning'
            : step.status === 'REJECTED'
            ? 'badge-danger'
            : 'badge-neutral';

        return (
          <div key={step.id} className={`v-step ${cls}`}>
            <div
              className="step-circle"
              style={{
                width: 26,
                height: 26,
                marginTop: 2,
                background:
                  step.status === 'APPROVED'
                    ? 'var(--status-success)'
                    : step.status === 'ACTIVE'
                    ? '#d97706'
                    : step.status === 'REJECTED'
                    ? 'var(--status-danger)'
                    : '#cbd5e1',
                color:
                  step.status === 'WAITING' || step.status === 'CANCELLED'
                    ? 'var(--ink-700)'
                    : '#ffffff',
              }}
            >
              <StepIcon status={step.status} order={step.step_order} />
            </div>

            <div className="v-step-body">
              <div className="v-step-top">
                <div style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--ink-900)' }}>
                  {step.step_order}. {step.department_name}
                </div>
                <span className={`badge ${badgeCls}`}>{STEP_STATUS_TR[step.status] || step.status}</span>
              </div>

              <div style={{ fontSize: 12.5, color: 'var(--ink-700)', marginTop: 2 }}>
                {step.approver_name}
                {step.approver_title ? ` · ${step.approver_title}` : ''}
              </div>

              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--ink-500)',
                  marginTop: 2,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <span>{step.approver_email}</span>
                {step.step_type === 'EXTERNAL_CUSTOMER' && (
                  <span className="badge badge-info" style={{ padding: '1px 6px', fontSize: 10.5 }}>
                    <Globe size={10} /> Harici Müşteri
                  </span>
                )}
              </div>

              {step.acted_at && (
                <div
                  style={{
                    fontSize: 11.5,
                    color: 'var(--ink-600)',
                    marginTop: 5,
                    display: 'flex',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <span>İşlem: {formatDateTR(step.acted_at)}</span>
                  {step.verification_code && (
                    <span className="mono" style={{ color: 'var(--ink-800)', fontWeight: 600 }}>
                      {step.verification_code}
                    </span>
                  )}
                </div>
              )}

              {step.action_note && (
                <div className="v-step-note">
                  <strong>{step.status === 'REJECTED' ? 'Ret Gerekçesi: ' : 'Not: '}</strong>
                  {step.action_note}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
