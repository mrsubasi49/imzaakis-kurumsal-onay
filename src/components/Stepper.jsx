import { Check, Clock, Globe, Minus, X } from 'lucide-react';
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
          <div key={step.stepOrder || idx} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <div className={`step-node ${cls}`}>
              <div className="step-circle">
                <StepIcon status={step.status} order={step.stepOrder} />
              </div>
              <div className="step-node-text">
                <div className="step-node-dept" title={step.departmentName}>
                  {step.departmentName}
                </div>
                <div className="step-node-person" title={step.approverName}>
                  {step.approverName}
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
          <div key={step.stepOrder} className={`v-step ${cls}`}>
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
              <StepIcon status={step.status} order={step.stepOrder} />
            </div>

            <div className="v-step-body">
              <div className="v-step-top">
                <div style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--ink-900)' }}>
                  {step.stepOrder}. {step.departmentName}
                </div>
                <span className={`badge ${badgeCls}`}>{STEP_STATUS_TR[step.status] || step.status}</span>
              </div>

              <div style={{ fontSize: 12.5, color: 'var(--ink-700)', marginTop: 2 }}>
                {step.approverName}
                {step.approverTitle ? ` · ${step.approverTitle}` : ''}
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
                <span>{step.approverEmail}</span>
                {step.stepType === 'EXTERNAL_CUSTOMER' && (
                  <span className="badge badge-info" style={{ padding: '1px 6px', fontSize: 10.5 }}>
                    <Globe size={10} /> Harici Müşteri
                  </span>
                )}
              </div>

              {step.actedAt && (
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
                  <span>İşlem: {formatDateTR(step.actedAt)}</span>
                  {step.verificationCode && (
                    <span className="mono" style={{ color: 'var(--ink-800)', fontWeight: 600 }}>
                      {step.verificationCode}
                    </span>
                  )}
                </div>
              )}

              {step.actionNote && (
                <div className="v-step-note">
                  <strong>{step.status === 'REJECTED' ? 'Ret Gerekçesi: ' : 'Not: '}</strong>
                  {step.actionNote}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
