import { getCurrentNetwork, type Network } from '../config/network-config';

const BlockbookBaseUrlMap: Record<Network, string> = {
    testnet: 'https://blockbook.testnet2.pearlnetwork.net',
    mainnet: 'https://blockbook.pearlnetwork.net',
};

function getBaseUrl(): string {
    return BlockbookBaseUrlMap[getCurrentNetwork()];
}

export const BlockbookClient = {
    async estimateFee(numBlocks: number) {
        const response = await fetch(`${getBaseUrl()}/api/v1/estimatefee/${numBlocks}`);
        const data = await response.json();
        // Blockbook reports PRL per kB (same convention as Bitcoin Core's
        // estimatesmartfee), while the UI works in PRL per virtual byte.
        return Number(data.result) / 1000;
    },
};
