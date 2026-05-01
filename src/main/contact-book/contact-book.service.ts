import { join } from 'path';
import { readJsonFile, writeJsonFile } from '../utils/json-file';

export interface Contact {
  id: string;
  name: string;
  platform: string;
  tags: string[];
  lastMessage: string;
  gmv: number;
  stage: string;
  updatedAt: number;
}

const SEED_CONTACTS: Omit<Contact, 'updatedAt'>[] = [
  { id: '1', name: '张小明', platform: 'wechat', tags: ['高价值', 'VIP'], lastMessage: '好的，我考虑一下', gmv: 12800, stage: '跟进中' },
  { id: '2', name: '李华',   platform: 'xhs',    tags: ['新客'],          lastMessage: '这个产品有优惠吗', gmv: 0,     stage: '意向' },
  { id: '3', name: '王芳',   platform: 'wechat', tags: ['老客', '复购'],  lastMessage: '上次那个还有货吗', gmv: 5600,  stage: '复购' },
  { id: '4', name: '陈大海', platform: 'wechat', tags: ['风险'],          lastMessage: '（7天未回复）',    gmv: 3200,  stage: '流失预警' },
  { id: '5', name: '刘明',   platform: 'douyin', tags: ['直播客'],        lastMessage: '直播里买的那个',   gmv: 890,   stage: '跟进中' },
];

export class ContactBookService {
  private readonly filePath: string;
  private contacts: Contact[];

  constructor(userDataDir: string) {
    this.filePath = join(userDataDir, 'contacts.json');
    this.contacts = this.load();
  }

  private load(): Contact[] {
    const existing = readJsonFile<Contact[] | null>(this.filePath, null);
    if (existing !== null) return existing;
    const seed = SEED_CONTACTS.map((c) => ({ ...c, updatedAt: Date.now() }));
    this.persist(seed);
    return seed;
  }

  private persist(contacts: Contact[]): void {
    writeJsonFile(this.filePath, contacts);
  }

  list(search?: string): Contact[] {
    if (!search) return this.contacts;
    const q = search.toLowerCase();
    return this.contacts.filter(
      (c) => c.name.toLowerCase().includes(q) || c.stage.toLowerCase().includes(q),
    );
  }

  upsert(contact: Omit<Contact, 'updatedAt'>): Contact {
    const updated: Contact = { ...contact, updatedAt: Date.now() };
    const idx = this.contacts.findIndex((c) => c.id === contact.id);
    if (idx >= 0) {
      this.contacts[idx] = updated;
    } else {
      this.contacts.push(updated);
    }
    this.persist(this.contacts);
    return updated;
  }

  remove(id: string): void {
    this.contacts = this.contacts.filter((c) => c.id !== id);
    this.persist(this.contacts);
  }
}
