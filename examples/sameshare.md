# Checking another project

[Sameshare](https://github.com/Driedsandwich/sameshare) is a contract for fund redemptions. This is what one could write about a run of its demo, in which holders asked for 600 shares and the cash covered 300. From this repository, `npm run check -- --file examples/sameshare.md` holds every line against the ledger.

The contract runs the published code, and still remembers that its first window paid out less than the fund had committed to:

```stellar-claims testnet
CAJJXS5OHC4EDEZWOW6BDON2IWMGDJ6XK6FERCB2NPBQBTXVUUSEIJKW runs 36dd958eb290acf0073e20c6a463ef5fdd6f34a5177f307a2e72152d20e1632a
CAJJXS5OHC4EDEZWOW6BDON2IWMGDJ6XK6FERCB2NPBQBTXVUUSEIJKW window(0) returns {"requested": "6000000000", "filled": "3000000000", "short": true}
```

The manager brought 306 XLM. Client 1001 of a broker had asked for 300 shares and got 153 XLM; Dana had asked for 200 and got 102:

```stellar-claims testnet
tx efa07b6388e65c599642e7f070075fb5886cf56d58c6a812fe348566d0fc0587 calls settle on CAJJXS5OHC4EDEZWOW6BDON2IWMGDJ6XK6FERCB2NPBQBTXVUUSEIJKW
tx efa07b6388e65c599642e7f070075fb5886cf56d58c6a812fe348566d0fc0587 moves 306 XLM to CAJJXS5OHC4EDEZWOW6BDON2IWMGDJ6XK6FERCB2NPBQBTXVUUSEIJKW
tx e870df7027422932d04691cdb796ac238491114ddc8a937b9ba3769f4469286f moves 153 XLM to MCRPVNZQNRAY6WQA7CWWOSRI5DHLQ56DPQKQUFDTLYOWA7MYSP3VEAAAAAAAAAAD5HS2U
tx 3da37d797a33d9e637c913a948ab55b79efa41afae6b7e241f2774946c339691 moves 102 XLM to GAOXACADH2HSWOLO7VEMCC56HSR5LBADCH5JGX7YOMU4WXBIKJNE55ST
```

The settlement also announced the shortfall as an event. The public servers keep events for seven days, so from January 2027 this line is reported as `expired`. The same fact stays checkable in `window(0)` above:

```stellar-claims testnet
tx efa07b6388e65c599642e7f070075fb5886cf56d58c6a812fe348566d0fc0587 emits closed from CAJJXS5OHC4EDEZWOW6BDON2IWMGDJ6XK6FERCB2NPBQBTXVUUSEIJKW with {"short": true}
```
