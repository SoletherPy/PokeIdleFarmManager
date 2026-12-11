# Testare PokeIdle Field Station

## Avviare il client desktop

Dalla cartella del progetto, con Node.js 22 o successivo, esegui questi comandi in PowerShell. Il primo installa le dipendenze ed è necessario al primo avvio da un nuovo checkout.

```powershell
npm.cmd ci
npm.cmd start
```

Si apre il dashboard Field Station. PowerShell resta occupato finché la finestra è aperta. Il client legge i quattro account e le preferenze già salvate in `%APPDATA%\PokeIdleFarmManager`. Il comando usato per il prototipo, `node .\field-station\run.cjs`, ora apre lo stesso client. Il profilo di prova separato `PokeIdleFarmManager-FieldStation` resta disponibile su disco.

## Eseguire i test

```powershell
npm.cmd test
npm.cmd run test:ui
```

Il primo comando esegue la suite del progetto. Il secondo esegue due verifiche con profili temporanei e dati sintetici. Su Linux usa una sessione grafica o `xvfb-run -a npm run test:ui`. Su macOS e Linux i comandi npm usano `npm` al posto di `npm.cmd`.

- Il test del browser apre l'interfaccia di produzione con quattro sessioni di esempio. Verifica i controlli, il layout a 960 e 390 pixel, le immagini locali, le lingue e la rilettura delle preferenze salvate.
- Il test desktop apre la finestra Electron con il motore reale. Verifica che il dashboard sia visibile, che arrivi la telemetria e che funzionino Route Scout, taglie, automazioni per account e impostazioni.

Entrambe le finestre si chiudono al termine. Due righe `PASS` e il codice di uscita zero indicano il successo. Puoi eseguire i controlli su disegni, icone, traduzioni e sessioni di esempio anche senza aprire finestre.

```powershell
node .\field-station\check.cjs
```

## Provare la UI con sessioni di esempio

```powershell
npm.cmd run preview
```

Apri nel browser l'indirizzo locale stampato nel terminale. Il server serve la stessa interfaccia del client e carica i dati di esempio solo per questa anteprima. Funziona anche senza Internet. Premi **Ctrl+C** nel terminale per chiuderlo.

| Azione | Risultato atteso |
| --- | --- |
| Avvia tutte le sessioni e poi iberna le farm | Il contatore passa da quattro sessioni attive a una. |
| Espandi il riepilogo di una sessione | Compaiono esperienza, profitto, sconfitte e catture. |
| Apri la bussola su una scheda account | Route Scout seleziona quell’account e permette di cambiare classifica o consultare le taglie. |
| Rinomina una farm nelle impostazioni | Il nuovo nome compare nella navigazione e sulla scheda. |
| Cambia la lingua tra inglese, portoghese e spagnolo | Le etichette del dashboard e delle impostazioni seguono la selezione. |

Il sorgente dei disegni genera anche le icone per la distribuzione desktop. Per ridisegnarle esegui `python field-station/art/draw.py` dalla radice del progetto. [Pixel art](art/draw.py) · [Icone dei controlli](../electron/ui/icons.js)
