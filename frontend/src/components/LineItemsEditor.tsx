import { useState, useEffect } from 'react';
import { api } from '../api/client';
import type { LineItem, Part, Service, WorkOrder } from '../api/types';

interface LineItemsEditorProps {
  workOrder: WorkOrder;
  onUpdate: (wo: WorkOrder) => void;
}

export default function LineItemsEditor({ workOrder, onUpdate }: LineItemsEditorProps) {
  const [services, setServices] = useState<Service[]>([]);
  const [parts, setParts] = useState<Part[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [serviceQty, setServiceQty] = useState('1');

  const [selectedPartId, setSelectedPartId] = useState('');
  const [partQty, setPartQty] = useState('1');

  const [addError, setAddError] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.services.list(), api.parts.list()])
      .then(([svcData, partData]) => {
        setServices(svcData);
        setParts(partData);
        if (svcData.length > 0) setSelectedServiceId(svcData[0].id);
        if (partData.length > 0) setSelectedPartId(partData[0].id);
        setLoadingCatalog(false);
      })
      .catch(() => {
        setLoadingCatalog(false);
      });
  }, []);

  const lineItems: LineItem[] = workOrder.lineItems ?? [];

  const total = lineItems.reduce((sum, li) => sum + li.quantity * li.unitPrice, 0);

  async function handleAddService(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedServiceId) return;
    setAddError(null);
    const svc = services.find((s) => s.id === selectedServiceId);
    if (!svc) return;
    try {
      const updated = await api.workOrders.addLineItem(workOrder.id, {
        type: 'SERVICE',
        serviceId: selectedServiceId,
        quantity: parseInt(serviceQty, 10),
        unitPrice: svc.price,
      });
      onUpdate(updated);
      setServiceQty('1');
    } catch (err: unknown) {
      setAddError(err instanceof Error ? err.message : 'Failed to add service');
    }
  }

  async function handleAddPart(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPartId) return;
    setAddError(null);
    const part = parts.find((p) => p.id === selectedPartId);
    if (!part) return;
    try {
      const updated = await api.workOrders.addLineItem(workOrder.id, {
        type: 'PART',
        partId: selectedPartId,
        quantity: parseInt(partQty, 10),
        unitPrice: part.salePrice,
      });
      onUpdate(updated);
      setPartQty('1');
    } catch (err: unknown) {
      setAddError(err instanceof Error ? err.message : 'Failed to add part');
    }
  }

  async function handleRemove(liId: string) {
    setRemovingId(liId);
    setAddError(null);
    try {
      const updated = await api.workOrders.removeLineItem(workOrder.id, liId);
      onUpdate(updated);
    } catch (err: unknown) {
      setAddError(err instanceof Error ? err.message : 'Failed to remove item');
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <div>
      <h3 style={{ fontSize: '16px', fontWeight: 600, marginBottom: '12px' }}>Line Items</h3>

      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', marginBottom: '16px' }}>
        <thead style={{ background: '#f8fafc' }}>
          <tr>
            <th style={thStyle}>Type</th>
            <th style={thStyle}>Description</th>
            <th style={thStyle}>Qty</th>
            <th style={thStyle}>Unit Price</th>
            <th style={thStyle}>Subtotal</th>
            <th style={thStyle}></th>
          </tr>
        </thead>
        <tbody>
          {lineItems.length === 0 ? (
            <tr>
              <td colSpan={6} style={{ padding: '16px', textAlign: 'center', color: '#94a3b8' }}>
                No line items yet.
              </td>
            </tr>
          ) : (
            lineItems.map((li) => (
              <tr key={li.id} style={{ borderTop: '1px solid #f1f5f9' }}>
                <td style={tdStyle}>{li.type}</td>
                <td style={tdStyle}>
                  {li.serviceId
                    ? (services.find(s => s.id === li.serviceId)?.name ?? li.serviceId)
                    : li.partId
                      ? (parts.find(p => p.id === li.partId)?.name ?? li.partId)
                      : '—'}
                </td>
                <td style={tdStyle}>{li.quantity}</td>
                <td style={tdStyle}>${li.unitPrice.toFixed(2)}</td>
                <td style={tdStyle}>${(li.quantity * li.unitPrice).toFixed(2)}</td>
                <td style={tdStyle}>
                  <button
                    onClick={() => handleRemove(li.id)}
                    disabled={removingId === li.id}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '4px',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '12px',
                      background: '#ef4444',
                      color: '#fff',
                    }}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))
          )}
        </tbody>
        <tfoot>
          <tr style={{ borderTop: '2px solid #e2e8f0' }}>
            <td colSpan={4} style={{ padding: '8px 12px', fontWeight: 600, fontSize: '14px', textAlign: 'right' }}>
              Total:
            </td>
            <td style={{ padding: '8px 12px', fontWeight: 700, fontSize: '14px' }} data-testid="line-items-total">
              ${total.toFixed(2)}
            </td>
            <td></td>
          </tr>
        </tfoot>
      </table>

      {addError && <p style={{ color: '#ef4444', fontSize: '14px', marginBottom: '8px' }}>{addError}</p>}

      {loadingCatalog ? (
        <p style={{ color: '#94a3b8' }}>Loading catalog...</p>
      ) : (
        <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
          <form onSubmit={handleAddService} style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div>
              <label style={{ fontSize: '12px', color: '#64748b', display: 'block', marginBottom: '4px' }}>Add Service</label>
              <select
                value={selectedServiceId}
                onChange={(e) => setSelectedServiceId(e.target.value)}
                aria-label="Select service"
                style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '14px' }}
              >
                {services.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ fontSize: '12px', color: '#64748b', display: 'block', marginBottom: '4px' }}>Qty</label>
              <input
                type="number"
                min="1"
                value={serviceQty}
                onChange={(e) => setServiceQty(e.target.value)}
                aria-label="Service quantity"
                style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '14px', width: '70px' }}
              />
            </div>
            <button
              type="submit"
              disabled={services.length === 0}
              style={{
                padding: '8px 16px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '14px',
                fontWeight: 500,
                background: '#3b82f6',
                color: '#fff',
              }}
            >
              Add
            </button>
          </form>

          <form onSubmit={handleAddPart} style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div>
              <label style={{ fontSize: '12px', color: '#64748b', display: 'block', marginBottom: '4px' }}>Add Part</label>
              <select
                value={selectedPartId}
                onChange={(e) => setSelectedPartId(e.target.value)}
                aria-label="Select part"
                style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '14px' }}
              >
                {parts.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ fontSize: '12px', color: '#64748b', display: 'block', marginBottom: '4px' }}>Qty</label>
              <input
                type="number"
                min="1"
                value={partQty}
                onChange={(e) => setPartQty(e.target.value)}
                aria-label="Part quantity"
                style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '14px', width: '70px' }}
              />
            </div>
            <button
              type="submit"
              disabled={parts.length === 0}
              style={{
                padding: '8px 16px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '14px',
                fontWeight: 500,
                background: '#3b82f6',
                color: '#fff',
              }}
            >
              Add
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

const thStyle: React.CSSProperties = {
  padding: '8px 12px',
  textAlign: 'left',
  fontSize: '12px',
  fontWeight: 600,
  color: '#64748b',
};

const tdStyle: React.CSSProperties = {
  padding: '8px 12px',
  color: '#1e293b',
};
