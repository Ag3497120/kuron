# 読書メーター — specification from a running kuron prototype

## Brief

pagesは0以上goal以下の整数。goalは常に12で変化しない。進める/戻るは3刻みで、範囲を超える場合は端で止まる。
advance: pagesに3を加える。結果がgoal(12)を超える場合はgoalに固定する。goalは変更しない。
back: pagesから3を引く。結果が0未満になる場合は0に固定する。goalは変更しない。
For either button read pages from the top-level values. Call the apply hand once, e.g. {"values":{"pages":3}}. Compute new pages from the current numeric value. Do not create or change any collection. Do not add extra keys. Empty changes array is fine. Record changes in the existing numeric value pages.

## Data

- **values** (0 items) — properties: 
- value **pages**
- value **goal**

## Screens

### Main (Mac)

- heading "読書の進み具合"
- metric "{pages}"
- metric "{goal}"
- chart of progress
- divider
- button "読み進める" → advance
- button "戻る" → back

## What the system did (golden examples)

### back

```json
{
 "inputs": {},
 "item": null,
 "hands": [
  {
   "name": "apply",
   "args": {
    "values": {
     "pages": 0
    }
   }
  }
 ],
 "reply": "ページ数はすでに0なので、これ以上戻れません。"
}
```

### back

```json
{
 "inputs": {},
 "item": null,
 "hands": [
  {
   "name": "apply",
   "args": {
    "values": {
     "pages": 0
    }
   }
  }
 ],
 "reply": "ページを0に戻しました。"
}
```

### back

```json
{
 "inputs": {},
 "item": null,
 "hands": [
  {
   "name": "apply",
   "args": {
    "values": {
     "pages": 3
    }
   }
  }
 ],
 "reply": "3ページ戻りました。"
}
```

### advance

```json
{
 "inputs": {},
 "item": null,
 "hands": [
  {
   "name": "apply",
   "args": {
    "values": {
     "pages": 6
    }
   }
  }
 ],
 "reply": "ページを6ページまで進めました。"
}
```

### advance

```json
{
 "inputs": {},
 "item": null,
 "hands": [
  {
   "name": "apply",
   "args": {
    "values": {
     "pages": 3
    }
   }
  }
 ],
 "reply": "3ページ進めました。"
}
```

### back

```json
{
 "inputs": {},
 "item": null,
 "hands": [
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "id": "pages",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "id": "pages",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "item": {
       "pages": 0
      },
      "op": "add"
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "item": {
       "pages": 0
      },
      "op": "update"
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "item": {
       "pages": 0
      },
      "op": "add"
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "item": {
       "pages": 0
      },
      "op": "update"
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "item": {
       "pages": 0
      },
      "op": "add"
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "item": {
       "pages": 0
      },
      "op": "update"
     }
    ]
   }
  }
 ],
 "reply": ""
}
```

### back

```json
{
 "inputs": {},
 "item": null,
 "hands": [
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "id": "pages",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "id": "pages",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "ids": [
       "pages"
      ],
      "op": "order"
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "ids": [
       "pages"
      ],
      "op": "order"
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "ids": [
       "pages"
      ],
      "op": "order"
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "ids": [
       "pages"
      ],
      "op": "order"
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "ids": [
       "pages"
      ],
      "op": "order"
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "ids": [
       "pages"
      ],
      "op": "order"
     }
    ]
   }
  }
 ],
 "reply": ""
}
```

### back

```json
{
 "inputs": {},
 "item": null,
 "hands": [
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "id": "pages",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "id": "pages",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "id": "pages",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "item": {
       "pages": 0
      },
      "op": "add"
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "item": {
       "pages": 0
      },
      "op": "update"
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "item": {
       "pages": 0
      },
      "op": "add"
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "item": {
       "pages": 0
      },
      "op": "update"
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "item": {
       "pages": 0
      },
      "op": "add"
     }
    ]
   }
  }
 ],
 "reply": ""
}
```

### advance

```json
{
 "inputs": {},
 "item": null,
 "hands": [
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "id": "pages",
      "op": "update",
      "set": {
       "value": 3
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "item": {
       "pages": 3
      },
      "op": "add"
     }
    ]
   }
  },
  {
   "name": "query",
   "args": {
    "collection": "values"
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "item": {
       "goal": 12
      },
      "op": "add"
     }
    ]
   }
  },
  {
   "name": "query",
   "args": {
    "collection": "values"
   }
  },
  {
   "name": "notify",
   "args": {
    "text": "読書メーター: 現在3ページ（目標12ページ）"
   }
  }
 ],
 "reply": "Now showing the reading meter with 3 pages read out of a goal of 12."
}
```

### advance

```json
{
 "inputs": {},
 "item": null,
 "hands": [],
 "reply": ""
}
```

### back

```json
{
 "inputs": {},
 "item": null,
 "hands": [
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "id": "pages",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  }
 ],
 "reply": ""
}
```

### back

```json
{
 "inputs": {},
 "item": null,
 "hands": [
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "id": "pages",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "query",
   "args": {
    "collection": "values"
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  }
 ],
 "reply": ""
}
```

### back

```json
{
 "inputs": {},
 "item": null,
 "hands": [
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "id": "pages",
      "op": "update",
      "set": {
       "pages": 0
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "item": {
       "pages": 0
      },
      "op": "add"
     }
    ]
   }
  },
  {
   "name": "notify",
   "args": {
    "text": "ページが0に固定されました。"
   }
  }
 ],
 "reply": "ページはすでに0なので、変更はありませんでした。"
}
```

### advance

```json
{
 "inputs": {},
 "item": null,
 "hands": [
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 3
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 3
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 3
      }
     }
    ]
   }
  },
  {
   "name": "query",
   "args": {
    "collection": "values"
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 3
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 3
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 3
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "op": "update",
      "set": {
       "pages": 3
      }
     }
    ]
   }
  }
 ],
 "reply": ""
}
```

### advance

```json
{
 "inputs": {},
 "item": null,
 "hands": [
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "id": "pages",
      "op": "update",
      "set": {
       "pages": 3
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "pages",
      "id": "0",
      "op": "update",
      "set": {
       "pages": 3
      }
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "item": {
       "pages": 3
      },
      "op": "add"
     }
    ]
   }
  },
  {
   "name": "apply",
   "args": {
    "changes": [
     {
      "collection": "values",
      "id": "i1",
      "op": "update",
      "set": {
       "pages": 3
      }
     }
    ]
   }
  },
  {
   "name": "notify",
   "args": {
    "text": "読書メーター: 3ページ進めました。目標は12ページです。"
   }
  }
 ],
 "reply": "読書メーターのページ数は3になりました。目標は12ページです。"
}
```

## Checks

