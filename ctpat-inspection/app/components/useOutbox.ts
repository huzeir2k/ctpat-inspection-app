import { useEffect, useState } from 'react';
import { OutboxItem } from '../models/outbox';
import OutboxService from '../services/OutboxService';

/** The inspections waiting to be sent, kept up to date as they are queued and sent. */
export default function useOutbox(): OutboxItem[] {
  const [items, setItems] = useState<OutboxItem[]>([]);
  useEffect(() => OutboxService.subscribe(setItems), []);
  return items;
}
