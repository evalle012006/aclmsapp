// AddLoanPage: getListGroup / getListClient / getListCoMaker query params and mapping,
// and the "Slot numbers — from group.availableSlots" effect.
import { UppercaseFirstLetter } from '@/lib/utils';

export function groupListParams({ rep, currentUserId, branchId, loId, occurence, mode }) {
    return rep === 4
        ? (mode === 'filter'
            ? { branchId, loId: currentUserId, occurence, mode: 'filter' }
            : { branchId, loId: currentUserId, occurence })
        : (mode === 'filter'
            ? { branchId, loId, occurence, mode: 'filter' }
            : { branchId, loId, occurence });
}

export function mapGroupList(groups) {
    return (groups || [])
        .map(g => ({ ...g, value: g._id, label: UppercaseFirstLetter(g.name) }))
        .sort((a, b) => a.groupNo - b.groupNo);
}

/** status: 'pending' (Prospect) | 'advance' (Reloan) | 'active' (Pending client) | 'offset' (Balik) */
export function clientListParams(status, { rep, currentUserId, groupId, oldBranchId, oldLoId }) {
    if (status === 'active') return { mode: 'view_only_no_exist_loan', groupId, status };
    if (status === 'advance') return { mode: 'view_existing_loan', groupId, status };
    if (status === 'offset') return { mode: 'view_offset', status, branchId: oldBranchId, loId: oldLoId, groupId };
    return rep === 4
        ? { mode: 'view_only_no_exist_loan', loId: currentUserId, groupId, status }
        : { mode: 'view_only_no_exist_loan', groupId, status };
}

export function mapClientList(status, resClients) {
    let clients = [];
    (resClients || []).forEach(client => {
        if (status === 'active' || status === 'advance') {
            const temp = {
                ...client.client,
                loans: [client],
                label: UppercaseFirstLetter(`${client.slotNo} - ${client.client.lastName}, ${client.client.firstName}`),
                value: client.client._id,
                slotNo: client.slotNo,
            };
            temp.loans[0] = { ...client };
            delete temp.loans[0].client;
            clients.push(temp);
        } else {
            clients.push({ ...client, label: UppercaseFirstLetter(`${client.lastName}, ${client.firstName}`), value: client._id });
        }
    });
    if (status === 'active' || status === 'advance') clients.sort((a, b) => a.slotNo - b.slotNo);
    return clients;
}

export function mapComakerList(resClients) {
    return (resClients || [])
        .map(l => ({
            slotNo:   l.slotNo,
            clientId: l.client?._id || l.clientId,
            value:    l.client?._id || l.clientId,
            label:    l.client
                ? `Slot ${l.slotNo} — ${l.client.lastName}, ${l.client.firstName}`.toUpperCase()
                : `Slot ${l.slotNo}`,
        }))
        .sort((a, b) => (a.slotNo || 999) - (b.slotNo || 999));
}

/** @returns {number[]} */
export function slotOptions({ group, offsetClient, isEdit, clientType, fromCI, slotReadOnly, slotNo }) {
    if (offsetClient) return Array.from({ length: 30 }, (_, i) => i + 1);
    if (group?.availableSlots?.length) {
        let slots = [...group.availableSlots];
        // Add client's own slot back if it's occupied but should be displayed
        if ((isEdit || clientType === 'active' || clientType === 'advance'
                || (fromCI && slotReadOnly))
            && slotNo && !slots.includes(parseInt(slotNo))) {
            slots.push(parseInt(slotNo));
        }
        return slots.sort((a, b) => a - b);
    }
    return Array.from({ length: 30 }, (_, i) => i + 1);
}
