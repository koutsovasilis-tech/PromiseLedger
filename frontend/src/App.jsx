function App() {
  return (
    <div style={{ padding: '20px', fontFamily: 'sans-serif' }}>
      <h1>Maritime AI Assistant</h1>
      <p>Καλώς ήρθες! Πώς μπορώ να βοηθήσω με τις ναυτιλιακές λειτουργίες σήμερα;</p>
      
      <div style={{ marginTop: '20px' }}>
        <input 
          type="t0ext" 
          placeholder="Γράψε την ερώτησή σου εδώ..." 
          style={{ padding: '10px', width: '300px', marginRight: '10px' }}
        />
        <button style={{ padding: '10px 20px', cursor: 'pointer' }}>
          Αποστολή
        </button>
      </div>
    </div>
  );
}

export default App;