const localKeyProvider = require('./keyProviders/localKeyProvider');

async function obterMasterKey() {
    // Futuramente:
    // if (process.env.KEY_PROVIDER === 'azure') {
    //     return azureKeyProvider.obterMasterKey();
    // }

    return localKeyProvider.obterMasterKey();
}

module.exports = {
    obterMasterKey
};
