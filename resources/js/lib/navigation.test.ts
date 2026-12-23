import { navigationLinks } from '@/lib/navigation';
import { describe, expect, it } from 'vitest';

const labels = (auth: Parameters<typeof navigationLinks>[0]) => navigationLinks(auth).map((link) => link.label);

describe('navigationLinks', () => {
    it('gives everyone Settings and Help', () => {
        expect(labels({ organization: { id: 1, name: 'Acme', admin: false }, platform: false })).toEqual(['Settings', 'Help']);
        expect(labels({ organization: null, platform: false })).toEqual(['Settings', 'Help']);
    });

    it('adds the Admin console for organization admins only', () => {
        expect(labels({ organization: { id: 1, name: 'Acme', admin: true }, platform: false })).toEqual(['Settings', 'Admin console', 'Help']);
    });

    it('adds the Platform console for platform operators', () => {
        expect(labels({ organization: null, platform: true })).toEqual(['Settings', 'Platform console', 'Help']);
    });
});
