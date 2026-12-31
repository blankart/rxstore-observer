![https://firebasestorage.googleapis.com/v0/b/reneenico-freedom-wall.appspot.com/o/RxStore%20Observable%20Banner.jpg?alt=media&token=84e14c8f-9a16-4bf8-8ebb-2d020a317746](https://firebasestorage.googleapis.com/v0/b/reneenico-freedom-wall.appspot.com/o/RxStore%20Observable%20Banner.jpg?alt=media&token=84e14c8f-9a16-4bf8-8ebb-2d020a317746)

# rxstore-observer
RxStore Observer is a redux-inspired state management library using [ReactiveX](http://reactivex.io/) at its core. This provides a complete tool for scalable javascript applications by offering built-in side-effects handling using *Observables.*

## Getting Started

---

Install using npm:

```jsx
npm install rxstore-observer --save
```

Install using yarn:
```
yarn add rxstore-observer
```

Or load it with a script tag. Only RxJS 6 has to be loaded before it, and everything is available on the `RxStoreObserver` global:

```html
<script src="https://unpkg.com/rxjs@6/bundles/rxjs.umd.min.js"></script>
<script src="https://unpkg.com/rxstore-observer"></script>
<script>
    const { createRxStore } = RxStoreObserver
</script>
```

## Decorator setup

The `RxModel` examples below use decorators. With TypeScript, enable them in your `tsconfig.json`:

```json
{
    "compilerOptions": {
        "experimentalDecorators": true,
        "emitDecoratorMetadata": true
    }
}
```

With Babel, use `@babel/plugin-proposal-decorators` (with `legacy: true`), `@babel/plugin-proposal-class-properties` and `babel-plugin-transform-typescript-metadata`.

## Usage Sample

```typescript
import { createRxStore, RxModel, ActionMethod, State } from 'rxstore-observer'

class Counter {
    @State counter = 0

    @ActionMethod
    increment() {
        this.counter+= 1
    }

    @ActionMethod
    decrement() {
        this.counter-= 1
    }
}

const { reducer, initialState, actions } = new RxModel( Counter )

// Create a new store instance using `createRxStore`
const store = createRxStore( reducer, initialState )
store.subscribe( (action) => {
    // Subscribing to any state changes inside your store container.
    console.log( 'ACTION DISPATCHED: ', action )
    console.log( 'CURRENT STATE: ', store.getState() ) 
} )

// Used for dispatching an action to the store.
store.dispatch( actions.increment() )
```

Output:
```
ACTION DISPATCHED: { type: '[Counter] increment', payload: [] }
CURRENT STATE: { counter: 1 }
```

Action methods must be synchronous. Use effects for asynchronous work. Inside a model, write helpers as regular methods: arrow function properties cannot see the current state.

---
## Using Redux Patterns

```typescript
import { createRxStore } from 'rxstore-observer'

const initialState = {
    counter: 0
}

const reducer = (state = initialState, action ) => {
    switch (action.type) {
        case 'INCREMENT': return { ...state, counter: state.counter + 1 }
        case 'DECREMENT': return { ...state, counter: state.counter - 1 }
        default: return state
    }
}

// Create a new store instance using `createRxStore`
const store = createRxStore( reducer )

const unsubscribe = store.subscribe( (action) => {
    // Subscribing to any state changes inside your store container.
    console.log( 'ACTION DISPATCHED: ', action )
    console.log( 'CURRENT STATE: ', store.getState() ) 
} )

// Used for dispatching an action to the store.
store.dispatch( { type: 'INCREMENT' } )

// Stop listening.
unsubscribe()
```


## Adding side effects

Effects are passed as the third argument of `createRxStore`. An effect receives the stream of actions and the stream of states, and returns a stream of actions to dispatch.

```typescript
import { createRxStore, RxModel, ActionMethod, State, ofType, Effect, ActionType } from 'rxstore-observer'
import { Observable } from 'rxjs'
import { debounceTime, mapTo } from 'rxjs/operators'

class Counter {
    @State counter = 0
    @State done = false

    // ActionType parameter should match its ActionMethod's method name!
    @ActionType('increment') incrementType: string
    @ActionMethod
    increment() {
        this.counter+= 1
    }

    @ActionType('decrement') decrementType: string
    @ActionMethod
    decrement() {
        this.counter-= 1
    }

    @ActionMethod
    setDone( value: boolean ) {
        this.done = value
    }

    // Using RxJS Observables!
    @Effect watchCounter1( action$: Observable<any> ) {
        return action$.pipe(
            ofType(this.incrementType, this.decrementType),
            mapTo(this.setDone(false))
        )
    }

    @Effect watchCounter2( action$: Observable<any> ) {
        return action$.pipe( 
            ofType(this.incrementType, this.decrementType),
            debounceTime(1000),
            mapTo(this.setDone(true))
        )
    }

}

const { reducer, initialState, actions, effects } = new RxModel( Counter )

// Create a new store instance using `createRxStore`
const store = createRxStore( reducer, initialState, effects )
store.subscribe( (action) => {
    // Subscribing to any state changes inside your store container.
    console.log( 'ACTION DISPATCHED: ', action )
    console.log( 'CURRENT STATE: ', store.getState() ) 
} )

store.dispatch( actions.increment() )
```

Output:
```
ACTION DISPATCHED: { type: '[Counter] increment', payload: [] }
CURRENT STATE: { counter: 1, done: false }
ACTION DISPATCHED: { type: '[Counter] setDone', payload: [ false ] }
CURRENT STATE: { counter: 1, done: false }

// After 1000ms
ACTION DISPATCHED: { type: '[Counter] setDone', payload: [ true ] }
CURRENT STATE: { counter: 1, done: true }
```

Action types are made of the class name and the method name. If two models have classes with the same name, the second one is labelled `[Counter#2]`, and so on.

---
## Errors

- An error thrown by a reducer reaches the code which called `dispatch`, and the state stays unchanged.
- An error thrown by a listener is reported asynchronously. The listener stays subscribed and the other listeners still run.
- An effect whose stream errors is stopped and the error is reported asynchronously. The other effects keep running. Use `catchError` inside your effects to keep them alive.

---
## Injectable Services

Decorate both the service and the model which uses it with `@Injectable`. Dependencies are declared as constructor parameters, and constructors should only store them.

```typescript
import { createRxStore, RxModel, State, ActionMethod, ActionType, Injectable, Effect, ofType } from 'rxstore-observer'
import { from, Observable, of } from 'rxjs'
import { catchError, mapTo, mergeMap } from 'rxjs/operators'

@Injectable
class UserService {
    url = '<USERS_API_HERE>'

    fetchUsers(): Observable<string[]> {
        return from( fetch( this.url ).then( response => response.json() ) )
    }
}

@Injectable
class UserStore {
    @State loading = false
    @State users: string[] = []

    @ActionType('fetchUsers') fetchUsersType: string

    @ActionMethod fetchUsers() {}
    @ActionMethod setUsers(users: string[]) { this.users = users }
    @ActionMethod setLoading(toggle: boolean) { this.loading = toggle }

    @Effect toggleLoading( action$: Observable<any> ) {
        return action$.pipe(
            ofType(this.fetchUsersType),
            mapTo(this.setLoading(true))
        )
    }

    @Effect fetchUsersEffect( action$: Observable<any> ) {
        return action$.pipe(
            ofType(this.fetchUsersType),
            mergeMap(() => this.userService.fetchUsers().pipe(
                mergeMap(users => of(
                    this.setUsers(users),
                    this.setLoading(false)
                )),
                catchError(() => of(this.setLoading(false)))
            )),
        )
    }

    constructor(
        protected userService: UserService
    ) {}
}

const { reducer, initialState, actions, effects } = new RxModel( UserStore )
const store = createRxStore( reducer, initialState, effects )
store.dispatch( actions.fetchUsers() )
```
