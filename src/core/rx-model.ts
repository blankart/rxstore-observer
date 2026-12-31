import { RxReducer, EffectFunction, ActionWithPayload } from '../types'

const RXSTORE_INJECTED_METAKEY = '__@@rxstore/injected'
const RXSTORE_ACTIONS_METAKEY = '__@@rxstore/actions'
const RXSTORE_ACTIONTYPES_METAKEY = '__@@rxstore/actionTypes'
const RXSTORE_FIELDS_METAKEY = '__@@rxstore/fields'
const RXSTORE_STATES_METAKEY = '__@@rxstore/states'
const RXSTORE_REDUCERSMAP_METAKEY = '__@@rxstore/reducersMap'
const RXSTORE_EFFECTS_METAKEY = '__@@rxstore/effects'

/**
 * Matches the source of functions which work with promises,
 * including transpiled async functions.
 */
const PROMISE_SOURCE_PATTERN = /\bnew Promise\b|\bPromise\s*\.|__awaiter|asyncToGenerator|regeneratorRuntime/

const classLabels = new WeakMap<Record<string, any>, string>()
const classNameCounts = new Map<string, number>()

/**
 * Unique label of a class, used as the prefix of its action types.
 * Classes sharing the same name get a number suffix.
 * 
 * @internal
 */
const __label = ( target: any ): string => {
    let label = classLabels.get( target )
    if ( label === undefined ) {
        const name: string = target.constructor.name
        const count = ( classNameCounts.get( name ) || 0 ) + 1
        classNameCounts.set( name, count )
        label = count === 1 ? name : `${ name }#${ count }`
        classLabels.set( target, label )
    }
    return label
}

/** @internal */
const __syncError = ( target: any, propertyKey: string | symbol ) =>
    new Error( `Action methods from \`${ target?.constructor?.name }\`: \`${ propertyKey.toString() }\` must be a synchronous function.` )

/** @internal */
const __genStateObject = <S>( classInstance: S, keys: Array<Partial<keyof S>> ): Partial<S> => {
    return ( keys || [] ).reduce( ( acc, curr ) => {
        return Object.prototype.hasOwnProperty.call( classInstance, curr ) ?
            { ...acc, [ curr ]: classInstance[ curr ] } :
            { ...acc, [ curr ]: null }
    }, {} as Partial<S> )
}

/**
 * Action creators and action type strings declared on a prototype.
 * 
 * @internal
 */
const __actionMembers = ( prototype: any ) => {
    const actions = { ...( Reflect.getMetadata( RXSTORE_ACTIONS_METAKEY, prototype ) || {} as any ) }
    const methods = ( Reflect.getMetadata( RXSTORE_ACTIONTYPES_METAKEY, prototype ) || {} ) as Record<string, string>
    const actionTypes: Record<string, string> = {}
    Object.keys( methods ).forEach( key => {
        const method = methods[ key ]
        /** Inherited action methods keep the label of the class which declared them. */
        actionTypes[ key ] = Object.prototype.hasOwnProperty.call( actions, method ) ?
            actions[ method ]().type :
            prototype[ key ]
    } )

    return { actions, actionTypes }
}

/** @internal */
const __genReducer = <S extends Record<string, any>, T extends ActionWithPayload>( base: any, reducersMap: any[], initialState: S ) => {
    const methods: Record<string, any> = {}
    const reducersByType = new Map<string, { key: string, fn: ( ...args: any ) => any }>()
    reducersMap.forEach( reducerMap => {
        methods[ reducerMap.key ] = reducerMap.fn
        reducersByType.set( reducerMap.type, reducerMap )
    } )

    return ( state: S = initialState, action: T ): S => {
        /** States saved before a new @State field was added are completed. */
        const missingKeys = Object.keys( initialState ).filter( key => ! Object.prototype.hasOwnProperty.call( state, key ) )
        const currentState: Record<string, any> = missingKeys.length ? { ...state } : state
        missingKeys.forEach( key => { currentState[ key ] = initialState[ key ] } )

        const matched = reducersByType.get( action.type as string )
        if ( ! matched ) {
            return currentState as S
        }

        const context = Object.assign( Object.create( base ), methods, currentState )
        const result = matched.fn.apply( context, action.payload || [] )

        if ( result && typeof result.then === 'function' ) {
            result.then( undefined, () => { return } )
            throw __syncError( base, matched.key )
        }

        return Object.keys( currentState )
            .reduce( ( acc, curr ) => ( { ...acc, [ curr ]: context[ curr ] } ), {} ) as S
    }
}

/** @internal */
const __genInjectedObject = ( target: any ) => {
    const { actions, actionTypes } = __actionMembers( target.prototype )

    return Object.assign(
        Object.create( target.prototype ),
        Reflect.getMetadata( RXSTORE_FIELDS_METAKEY, target ),
        actions,
        actionTypes
    )
}

/** @internal InjectableModule container */
export const Injectable: ClassDecorator = ( target: any ) => { 
    const paramTypes: any[] = Reflect.getMetadata( 'design:paramtypes', target ) || []
    const states: any[] = Reflect.getMetadata( RXSTORE_STATES_METAKEY, target.prototype ) || []
    const fields: Record<string, any> = {}

    /** access injectable from constructor */
    const newInstance = new target( ...paramTypes )
    Object.keys( newInstance ).forEach( key => {
        const value = newInstance[ key ]
        if ( typeof value === 'function' && paramTypes.includes( value ) ) {
            if ( ! Reflect.hasMetadata( RXSTORE_INJECTED_METAKEY, value ) ) {
                console.warn( `${ value.name } is not an injectable class. Make sure to decorate your class with @Injectable to access it.` )
                return
            }

            target.prototype[ key ] = __genInjectedObject( value )
        } else if ( value !== undefined && ! states.includes( key ) ) {
            fields[ key ] = value
        }
    } )

    /** make this class injectable */
    Reflect.defineMetadata( RXSTORE_FIELDS_METAKEY, fields, target )
    Reflect.defineMetadata( RXSTORE_INJECTED_METAKEY, paramTypes, target )
}

/** @internal */
export class RxModel<
    S extends Record<string, any>,
    A extends Record<string, ( ...args: any ) => void>,
    I extends new ( ...args: any ) => any = new ( ...args: any ) => any
> {
    initialState: S
    actions: { [ K in keyof A ]: ( ...a: Parameters<A[K]> ) => ActionWithPayload<K, Parameters<A[K]>> }
    effects: Array<EffectFunction<S, { [ K in keyof A ]: ActionWithPayload<K,Parameters<A[K]>> }[ keyof A ]>>
    reducer: RxReducer<S, { [ K in keyof A ]: ActionWithPayload<K,Parameters<A[K]>> }[ keyof A ]>

    constructor( ClassInstance: I ) {
        this.init( ClassInstance )
    }

    init( ClassInstance: I ) {
        const { prototype } = ClassInstance
        const targetInstance = new ClassInstance()
        const states = ( Reflect.getMetadata( RXSTORE_STATES_METAKEY, prototype ) || [] ) as []
        const reducersMap = ( Reflect.getMetadata( RXSTORE_REDUCERSMAP_METAKEY, prototype ) || [] ) as []
        const effects = ( Reflect.getMetadata( RXSTORE_EFFECTS_METAKEY, prototype ) || [] ) as Array<EffectFunction<S, { [ K in keyof A ]: ActionWithPayload<K,Parameters<A[K]>> }[ keyof A ]>>
        const initialState = __genStateObject( targetInstance, states ) as S
        const { actions, actionTypes } = __actionMembers( prototype )

        /** `this` of the action methods and effects. */
        const base = Object.create( prototype )
        Object.keys( targetInstance ).forEach( key => {
            if ( targetInstance[ key ] !== undefined && ! ( states as string[] ).includes( key ) ) {
                base[ key ] = targetInstance[ key ]
            }
        } )
        Object.assign( base, actions, actionTypes )

        this.actions = actions
        this.initialState = initialState
        this.reducer = __genReducer( base, reducersMap, initialState )
        this.effects = effects.map( v => v.bind( base ) )
    }
}

export const ActionMethod = <
    T extends ActionWithPayload
>( target: any, propertyKey: string | symbol, descriptor: TypedPropertyDescriptor<{ ( ...args: any ): void | undefined }> ) => {
    const fn = descriptor.value
    /**
     * Don't allow promise based actions since reducers are designed to be
     * synchronous. The method is never executed here.
     */
    if (
        Object.prototype.toString.call( fn ) === '[object AsyncFunction]' ||
        PROMISE_SOURCE_PATTERN.test( Function.prototype.toString.call( fn ) )
    ) {
        throw __syncError( target, propertyKey )
    }

    const type = `[${ __label( target ) }] ${ propertyKey.toString() }`

    Reflect.defineMetadata( RXSTORE_ACTIONS_METAKEY, {
        ...( Reflect.getMetadata( RXSTORE_ACTIONS_METAKEY, target ) || {} as any ),
        [ propertyKey ]: ( ...payload: T['payload'] ) => ( { type, payload } )
    }, target )

    Reflect.defineMetadata( RXSTORE_REDUCERSMAP_METAKEY, [
        ...( Reflect.getMetadata( RXSTORE_REDUCERSMAP_METAKEY, target ) || [] as any ),
        {
            type,
            key: propertyKey.toString(),
            fn
        }
    ], target )
}

export const Effect = ( target: any, propertyKey: string | symbol, descriptor: PropertyDescriptor ) => {
    Reflect.defineMetadata( RXSTORE_EFFECTS_METAKEY, [
        ...( Reflect.getMetadata( RXSTORE_EFFECTS_METAKEY, target ) || [] as any ),
        descriptor.value
    ], target )
}

export const State = ( target: any, propertyKey: any ) => {
    Reflect.defineMetadata( RXSTORE_STATES_METAKEY, [
        ...( Reflect.getMetadata( RXSTORE_STATES_METAKEY, target ) || [] as any ),
        propertyKey
    ], target )
}

export const ActionType = ( method: string ) => {
    return ( target: any, propertyKey: string | symbol  ) => {
        target[ propertyKey.toString() ] = `[${ __label( target ) }] ${ method }`
        Reflect.defineMetadata( RXSTORE_ACTIONTYPES_METAKEY, {
            ...( Reflect.getMetadata( RXSTORE_ACTIONTYPES_METAKEY, target ) || {} as any ),
            [ propertyKey.toString() ]: method
        }, target )
    }
}